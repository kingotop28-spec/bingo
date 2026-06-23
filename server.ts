import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import crypto from 'crypto';
import { db } from './server/db';

dotenv.config();

const PORT = 3000;

function parseTelebirrSMS(text: string): { transactionId: string | null; amount: number | null } {
  let transactionId: string | null = null;
  let amount: number | null = null;

  // Search patterns for transaction ID: look for custom labels or known format keywords (Y..., TXN...)
  const txPatterns = [
    /(?:transaction\s*id|transaction\s*ref|ref\s*no|ref\.no|ref|መለያ|ቁጥር|id)[:\s-]+([A-Z0-9]{6,15})/i,
    /\b(Y[A-Z0-9]{7,15})\b/i,
    /\b(TXN[A-Z0-9]{6,15})\b/i,
    /transaction\s+([A-Z0-9]{8,15})\s+is\s+successful/i,
    /መለያ[:\s]+([A-Z0-9]{6,15})/i,
    /ቁጥር[:\s]+([A-Z0-9]{6,15})/i
  ];

  for (const pattern of txPatterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      const potential = match[1].trim().toUpperCase();
      if (/^[A-Z0-9]{6,15}$/.test(potential)) {
        transactionId = potential;
        break;
      }
    }
  }

  // Fallback pattern matching for transaction ref
  if (!transactionId) {
    const fallbackMatch = text.match(/\b(Y[A-Z0-9]{7,12})\b/i) || text.match(/\b(TXN[A-Z0-9]{6,12})\b/i);
    if (fallbackMatch) {
      transactionId = fallbackMatch[1].trim().toUpperCase();
    }
  }

  if (!transactionId) {
    // Check words for uppercase alphanumeric containing both letters and numbers
    const words = text.split(/[\s,.:;!?]+/);
    for (const w of words) {
      const cleanWord = w.toUpperCase();
      if (/^[A-Z0-9]{8,15}$/.test(cleanWord) && 
          !/^(ETB|BINGO|TOKYO|TELEBIRR|CHAPA|SIMULATOR)$/.test(cleanWord) &&
          /[0-9]/.test(cleanWord) && /[A-Z]/.test(cleanWord)) {
        transactionId = cleanWord;
        break;
      }
    }
  }

  // Amount extraction patterns
  const amtPatterns = [
    /etb\s*(\d+(?:\.\d{1,2})?)/i,
    /(\d+(?:\.\d{1,2})?)\s*etb/i,
    /ብር\s*(\d+(?:\.\d{1,2})?)/i,
    /(\d+(?:\.\d{1,2})?)\s*ብር/i,
    /amount[:\s-]+(\d+(?:\.\d{1,2})?)/i,
    /የተከፈለው[:\s-]+(\d+(?:\.\d{1,2})?)/i,
    /sent\s*(\d+(?:\.\d{1,2})?)/i,
    /received\s*(\d+(?:\.\d{1,2})?)/i
  ];

  for (const pattern of amtPatterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      amount = parseFloat(match[1]);
      break;
    }
  }

  // Fallback amount matching for popular values to be user-friendly
  if (amount === null) {
    const numbers = text.match(/\b(10|20|50|100|150|200|250|300|400|500|600|700|800|900|1000|1500|2000|3000|5000)\b/);
    if (numbers) {
      amount = parseFloat(numbers[1]);
    }
  }

  return { transactionId, amount };
}

async function start() {
  const app = express();
  app.use(express.json());

  // Create HTTP Server
  const server = http.createServer(app);

  // Setup WebSocket Server
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Map<WebSocket, { userId?: string; roomId?: string }>();

  // WebSocket handling
  server.on('upgrade', (request, socket, head) => {
    const { pathname } = new URL(request.url || '', `http://${request.headers.host}`);
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  function broadcastLobbyState() {
    const rooms = db.getRooms();
    const history = db.getHistory();
    const payload = JSON.stringify({
      type: 'LOBBY_UPDATE',
      rooms,
      history
    });

    for (const [ws, data] of clients.entries()) {
      if (ws.readyState === WebSocket.OPEN && (!data.roomId || data.roomId === 'LOBBY')) {
        ws.send(payload);
      }
    }
  }

  function broadcastRoomState(roomId: string) {
    const room = db.getRoom(roomId);
    if (!room) return;

    for (const [ws, data] of clients.entries()) {
      if (ws.readyState === WebSocket.OPEN && data.roomId === roomId) {
        const uId = data.userId || '';
        const card = db.getPlayerCard(roomId, uId);
        const user = db.getUser(uId);

        ws.send(JSON.stringify({
          type: 'ROOM_UPDATE',
          room,
          card,
          balance: user?.balance || 0
        }));
      }
    }

    // Keep lobby informed of state shifts (such as count changes)
    broadcastLobbyState();
  }

  wss.on('connection', (ws: WebSocket) => {
    clients.set(ws, {});

    ws.on('message', (message: string) => {
      try {
        const data = JSON.parse(message);

        switch (data.type) {
          case 'SUBSCRIBE_LOBBY': {
            clients.set(ws, { userId: data.userId, roomId: 'LOBBY' });
            ws.send(JSON.stringify({
              type: 'LOBBY_UPDATE',
              rooms: db.getRooms(),
              history: db.getHistory()
            }));
            break;
          }

          case 'SUBSCRIBE_ROOM': {
            clients.set(ws, { userId: data.userId, roomId: data.roomId });
            const room = db.getRoom(data.roomId);
            if (room) {
              const card = db.getPlayerCard(data.roomId, data.userId);
              const user = db.getUser(data.userId);
              
              ws.send(JSON.stringify({
                type: 'ROOM_UPDATE',
                room,
                card,
                balance: user?.balance || 0
              }));
            }
            break;
          }

          case 'MARK_NUMBER': {
            const { roomId, userId, row, col, cardNum } = data;
            const card = db.getPlayerCard(roomId, userId) as any;
            if (card) {
              if (cardNum === 2 && card.markedGrid2) {
                card.markedGrid2[row][col] = true;
              } else {
                card.markedGrid[row][col] = true;
              }
              db.save();
              broadcastRoomState(roomId);
            }
            break;
          }

          case 'LEAVE_ROOM': {
            clients.set(ws, { userId: data.userId, roomId: 'LOBBY' });
            broadcastLobbyState();
            break;
          }
        }
      } catch (err) {
        console.error('Error parsing inbound WebSocket message:', err);
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
    });
  });

  // Background tick loop (runs once per second)
  setInterval(() => {
    const rooms = db.getRooms();
    for (const r of rooms) {
      if (r.state === 'LOBBY') {
        const realPlayers = r.players.filter(pId => !['user-ethio1', 'user-ethio2', 'user-ethio3', 'user-ethio4'].includes(pId));
        if (realPlayers.length >= 2) {
          r.countdown -= 1;
          if (r.countdown <= 0) {
            r.state = 'PLAYING';
            r.drawnNumbers = [];
            r.luckyNumber = undefined;
            r.nextDrawIn = 3; // Fast Game Pace (3 seconds)
            broadcastRoomState(r.id);
          } else {
            broadcastRoomState(r.id);
          }
        } else {
          if (r.countdown !== 30) {
            r.countdown = 30; // reset
            broadcastRoomState(r.id);
          }
        }
      } else if (r.state === 'PLAYING') {
        r.nextDrawIn -= 1;
        if (r.nextDrawIn <= 0) {
          db.drawNumber(r.id);
          r.nextDrawIn = 3; // Fast Game Pace (3 seconds)
          
          // Check if any bot completed BINGO
          checkBotBingos(r.id);
          
          broadcastRoomState(r.id);
        } else {
          broadcastRoomState(r.id);
        }
      } else if (r.state === 'FINISHED') {
        r.countdown -= 1;
        if (r.countdown <= -15) { // 15s of celebration screen
          db.forceResetRoom(r.id);
          broadcastRoomState(r.id);
        } else {
          broadcastRoomState(r.id);
        }
      }
    }
  }, 1000);

  function checkBotBingos(roomId: string) {
    const room = db.getRoom(roomId);
    if (!room || room.state !== 'PLAYING') return;

    const botIds = ['user-ethio1', 'user-ethio2', 'user-ethio3', 'user-ethio4'];
    const joinedBots = room.players.filter(pId => botIds.includes(pId));

    for (const botId of joinedBots) {
      const card = db.getPlayerCard(roomId, botId);
      if (!card) continue;

      const grid = card.grid;
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          const val = grid[r][c];
          if (val === 'FREE' || room.drawnNumbers.includes(val)) {
            card.markedGrid[r][c] = true;
          }
        }
      }

      const board = card.markedGrid;
      let hasBingo = false;

      // rows
      for (let r = 0; r < 5; r++) {
        if (board[r].every(v => v)) hasBingo = true;
      }
      // cols
      for (let c = 0; c < 5; c++) {
        let colWin = true;
        for (let r = 0; r < 5; r++) {
          if (!board[r][c]) colWin = false;
        }
        if (colWin) hasBingo = true;
      }
      // diagonals
      let d1 = true, d2 = true;
      for (let i = 0; i < 5; i++) {
        if (!board[i][i]) d1 = false;
        if (!board[4-i][i]) d2 = false;
      }
      if (d1 || d2) hasBingo = true;

      // Two Diagonal Corners
      if (board[0][0] && board[0][4] && board[4][0] && board[4][4]) {
        hasBingo = true;
      }

      if (hasBingo) {
        // Bots have a 40% probability per number draw of shouting BINGO, simulating human attention latency
        if (Math.random() < 0.40) {
          const result = db.verifyBingo(roomId, botId);
          if (result.success) {
            console.log(`Bot ${botId} marked Bingo in room ${roomId}`);
            break;
          }
        }
      }
    }
  }

  // --- REST ENDPOINTS ---

  // User details retrieval or lazy creation
  app.get('/api/me', (req, res) => {
    const { userId, username, email } = req.query;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    const user = db.getOrCreateUser(userId as string, username as string, email as string);
    res.json(user);
  });

  // Get active rooms list
  app.get('/api/rooms', (req, res) => {
    res.json(db.getRooms());
  });

  // Get game history
  app.get('/api/history', (req, res) => {
    res.json(db.getHistory());
  });

  // Join a Bingo Room Lobby
  app.post('/api/rooms/join', (req, res) => {
    const { userId, roomId, selectedCards } = req.body;
    if (!userId || !roomId) {
      return res.status(400).json({ error: 'userId and roomId are required' });
    }
    const result = db.joinRoom(userId, roomId, selectedCards);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    broadcastRoomState(roomId);
    res.json({ success: true, card: db.getPlayerCard(roomId, userId) });
  });

  // Claim BINGO manual submission
  app.post('/api/rooms/bingo', (req, res) => {
    const { userId, roomId } = req.body;
    if (!userId || !roomId) {
      return res.status(400).json({ error: 'userId and roomId are required' });
    }
    const result = db.verifyBingo(roomId, userId);
    if (!result.success) {
      return res.status(400).json({ error: result.reason });
    }
    broadcastRoomState(roomId);
    res.json({ success: true, message: '🎉 CONGRATULATIONS! BINGO VERIFIED!' });
  });

  // Reset a finished or stuck room manually (Admin/Debugging utility)
  app.post('/api/rooms/reset', (req, res) => {
    const { roomId } = req.body;
    db.forceResetRoom(roomId);
    broadcastRoomState(roomId);
    res.json({ success: true });
  });

  // Start a room immediately (Play Now)
  app.post('/api/rooms/start-now', (req, res) => {
    const { roomId } = req.body;
    if (!roomId) {
      return res.status(400).json({ error: 'roomId is required' });
    }
    const room = db.getRoom(roomId);
    if (room && room.state === 'LOBBY') {
      room.state = 'PLAYING';
      room.drawnNumbers = [];
      room.luckyNumber = undefined;
      room.nextDrawIn = 3;
      db.save();
      broadcastRoomState(roomId);
      return res.json({ success: true });
    }
    res.status(400).json({ error: 'Room cannot be started immediately' });
  });

  // --- CHAPA PAYMENT API ---

  // Deposit Initiation Endpoint
  app.post('/api/payments/deposit', async (req, res) => {
    const { userId, amount, paymentMethod, email, firstName } = req.body;
    
    if (!userId || !amount) {
      return res.status(400).json({ error: 'userId and amount are required' });
    }

    const numericAmount = parseFloat(amount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'Invalid deposit amount' });
    }

    const isLive = paymentMethod === 'CHAPA_LIVE';
    const dep = db.createDeposit(userId, numericAmount, isLive);

    if (isLive) {
      // Validate secret keys
      const secretKey = process.env.CHAPA_SECRET_KEY;
      if (!secretKey) {
        return res.status(400).json({ 
          error: 'Chapa Secret Key is not configured on the backend. Please use the Local Simulator for seamless testing or configure CHAPA_SECRET_KEY in settings.' 
        });
      }

      try {
        const callbackUrl = `${process.env.APP_URL || ''}/api/webhook/chapa`;
        const returnUrl = `${req.headers.origin || ''}/?tx_ref=${dep.txRef}`;

        const chapaResponse = await fetch('https://api.chapa.co/v1/transaction/initialize', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${secretKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            amount: numericAmount.toString(),
            currency: 'ETB',
            email: email || 'payer@tokyobingo.jp',
            first_name: firstName || 'Tokyo',
            last_name: 'Player',
            tx_ref: dep.txRef,
            callback_url: callbackUrl,
            return_url: returnUrl,
            customization: {
              title: 'Bingo Wallet Deposit',
              description: `Deposit of ${numericAmount} ETB into wallet`
            }
          })
        });

        const chapaData: any = await chapaResponse.json();

        if (chapaResponse.ok && chapaData.status === 'success' && chapaData.data?.checkout_url) {
          return res.json({ success: true, checkoutUrl: chapaData.data.checkout_url, txRef: dep.txRef });
        } else {
          console.error('Chapa init failure response:', chapaData);
          return res.status(500).json({ 
            error: chapaData.message || 'Failed to communicate with Chapa. Verify secret authorization key formats.' 
          });
        }
      } catch (err: any) {
        console.error('Chapa network error:', err);
        return res.status(500).json({ error: 'Payment gateway error: ' + err.message });
      }
    } else {
      // Return a simulated redirect to local UI
      const mockCheckoutUrl = `${req.headers.origin || ''}/?simulate_deposit=true&tx_ref=${dep.txRef}&amount=${numericAmount}`;
      return res.json({ success: true, checkoutUrl: mockCheckoutUrl, txRef: dep.txRef });
    }
  });

  // Secure Live Webhook listener
  app.post('/api/webhook/chapa', async (req, res) => {
    const signature = req.headers['x-chapa-signature'];
    const webhookSecret = process.env.CHAPA_WEBHOOK_SECRET || process.env.CHAPA_SECRET_KEY;

    if (webhookSecret && signature) {
      const matchHash = crypto
        .createHmac('sha256', webhookSecret)
        .update(JSON.stringify(req.body))
        .digest('hex');

      if (matchHash !== signature) {
        console.warn('Webhook received but signature check failed!');
        return res.status(401).send('Signature match failed');
      }
    }

    const { tx_ref, status } = req.body;
    
    // Server-to-server verification with Chapa API for safety
    if (status === 'success' && tx_ref) {
      const deposit = db.getDepositByRef(tx_ref);
      if (deposit && deposit.status === 'PENDING') {
        const secretKey = process.env.CHAPA_SECRET_KEY;
        if (secretKey) {
          try {
            const verifyCall = await fetch(`https://api.chapa.co/v1/transaction/verify/${tx_ref}`, {
              headers: { 'Authorization': `Bearer ${secretKey}` }
            });
            const verifyData: any = await verifyCall.json();
            
            if (verifyCall.ok && verifyData.status === 'success' && verifyData.data?.status === 'success') {
              db.finalizeDeposit(tx_ref, 'SUCCESS');
              console.log(`Wallet Deposit Verified for tx_ref ${tx_ref}`);
            }
          } catch (verifyErr) {
            console.error('Failed verifications of Chapa webhook reference:', verifyErr);
          }
        } else {
          // If webhook secret configured without key, accept fallback
          db.finalizeDeposit(tx_ref, 'SUCCESS');
        }
      }
    }

    res.sendStatus(200);
  });

  // Simulated Webhook trigger (Local developer sandbox helper)
  app.post('/api/webhook/chapa-simulate', (req, res) => {
    const { tx_ref, status } = req.body;
    if (!tx_ref) {
      return res.status(400).json({ error: 'tx_ref is required' });
    }

    const success = db.finalizeDeposit(tx_ref, status === 'SUCCESS' ? 'SUCCESS' : 'FAILED');
    if (success) {
      const deposit = db.getDepositByRef(tx_ref);
      return res.json({ 
        success: true, 
        message: `Simulator credited ${deposit?.amount} ETB successfully.`,
        deposit 
      });
    }

    res.status(400).json({ error: 'Transaction already processed or not found' });
  });

  // Get Deposit History list
  app.get('/api/payments/deposits', (req, res) => {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    res.json(db.getDeposits(userId as string));
  });

  // Manual Telebirr SMS Verification Endpoint
  app.post('/api/payments/telebirr-manual', (req, res) => {
    const { userId, smsText } = req.body;
    if (!userId || !smsText) {
      return res.status(400).json({ error: 'userId and SMS text are required.' });
    }

    const { transactionId, amount } = parseTelebirrSMS(smsText);

    if (!transactionId) {
      return res.status(400).json({ 
        error: 'የግብይት መለያ (Transaction ID) ከጽሑፉ ውስጥ ማግኘት አልተቻለም። እባክዎ ትክክለኛውን የቴሌብር SMS ሙሉ በሙሉ መገልበጥዎን ያረጋግጡ።' 
      });
    }

    if (!amount || amount <= 0) {
      return res.status(400).json({ 
        error: 'የብር መጠን (Amount) ከጽሑፉ ውስጥ ማግኘት አልተቻለም። እባክዎ ትክክለኛውን የቴሌብር SMS ሙሉ በሙሉ መገልበጥዎን ያረጋግጡ።' 
      });
    }

    // Check if the transaction ID is already used
    if (db.isTelebirrTxIdUsed(transactionId)) {
      return res.status(400).json({ 
        error: 'ይህ የክፍያ ቁጥር አስቀድሞ ጥቅም ላይ ውሏል!' 
      });
    }

    // Unique transaction - register
    db.registerTelebirrTxId(transactionId);

    // Create a deposit record for tracking
    const dep = db.createDeposit(userId, amount, false);
    dep.txRef = `TELEBIRR-MANUAL-${transactionId}`;
    
    // Finalize deposit which credits the user immediately
    db.finalizeDeposit(dep.txRef, 'SUCCESS');

    res.json({
      success: true,
      amount,
      transactionId,
      message: 'ክፍያዎ በተሳካ ሁኔታ ተረጋግጧል!'
    });
  });

  // --- WITHDRAWALS ---

  // Request withdrawal
  app.post('/api/withdrawals', (req, res) => {
    const { userId, amount, bankName, accountNumber, accountHolderName } = req.body;
    if (!userId || !amount || !bankName || !accountNumber || !accountHolderName) {
      return res.status(400).json({ error: 'All withdrawal details are required' });
    }

    const numericAmount = parseFloat(amount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'Invalid withdrawal amount' });
    }

    const result = db.createWithdrawal(userId, numericAmount, bankName, accountNumber, accountHolderName);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    res.json(result.withdrawal);
  });

  // Get user withdrawals history
  app.get('/api/withdrawals', (req, res) => {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    res.json(db.getWithdrawals(userId as string));
  });

  // Admin approvals query
  app.get('/api/admin/withdrawals', (req, res) => {
    res.json(db.getAllWithdrawals());
  });

  // Admin Approve Action
  app.post('/api/admin/withdrawals/approve', (req, res) => {
    const { id } = req.body;
    const success = db.approveWithdrawal(id);
    if (!success) {
      return res.status(400).json({ error: 'Withdrawal not found or already processed' });
    }
    res.json({ success: true, message: 'Withdrawal completed.' });
  });

  // Admin Reject Action
  app.post('/api/admin/withdrawals/reject', (req, res) => {
    const { id } = req.body;
    const success = db.rejectWithdrawal(id);
    if (!success) {
      return res.status(400).json({ error: 'Withdrawal not found or already processed' });
    }
    res.json({ success: true, message: 'Withdrawal rejected and funds refunded.' });
  });

  // --- VITE MIDDLEWARES FOR DEV & PROD ---

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    // Prod bundle static hosting
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server fully started on port ${PORT}`);
  });
}

start().catch(err => {
  console.error('Fatal crash on startup:', err);
});
