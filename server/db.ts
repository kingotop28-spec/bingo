import fs from 'fs';
import path from 'path';
import { ServerState, User, GameRoom, BingoGrid, BingoCard, Deposit, Withdrawal, GameHistoryEntry } from '../src/types';

const DB_FILE = path.join(process.cwd(), 'db.json');

const INITIAL_ROOMS: GameRoom[] = [
  {
    id: 'room-20',
    name: 'Shibuya Crossing (Low Hold)',
    entryFee: 20,
    state: 'LOBBY',
    players: [],
    drawnNumbers: [],
    prizePool: 0,
    countdown: 30, // seconds
    nextDrawIn: 3,
  },
  {
    id: 'room-50',
    name: 'Shinjuku Neon Deluxe',
    entryFee: 50,
    state: 'LOBBY',
    players: [],
    drawnNumbers: [],
    prizePool: 0,
    countdown: 45,
    nextDrawIn: 3,
  },
  {
    id: 'room-100',
    name: 'Ginza High Roller (Gold)',
    entryFee: 100,
    state: 'LOBBY',
    players: [],
    drawnNumbers: [],
    prizePool: 0,
    countdown: 60,
    nextDrawIn: 3,
  }
];

class DatabaseManager {
  private state: ServerState = {
    users: {},
    rooms: {},
    cards: {},
    deposits: [],
    withdrawals: [],
    history: [],
    verifiedTelebirrTxIds: []
  };

  constructor() {
    this.load();
    this.initializeRooms();
  }

  private load() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const data = fs.readFileSync(DB_FILE, 'utf-8');
        this.state = JSON.parse(data);
        if (!this.state.verifiedTelebirrTxIds) {
          this.state.verifiedTelebirrTxIds = [];
        }
        console.log('Database loaded successfully from path db.json');
      } else {
        this.createMockUsers();
        this.save();
      }
    } catch (err) {
      console.error('Failed to load database, resetting state:', err);
      this.createMockUsers();
    }
  }

  public save() {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(this.state, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to write database:', err);
    }
  }

  private initializeRooms() {
    // Reset room states to LOBBY on start, but keep history and users
    this.state.rooms = {};
    this.state.cards = {};
    for (const r of INITIAL_ROOMS) {
      this.state.rooms[r.id] = { ...r };
      this.state.cards[r.id] = {};
    }
    this.save();
  }

  private createMockUsers() {
    // Some pre-configured users so the lobby looks alive with Tokyo players
    const users: Record<string, User> = {
      'user-ethio1': { id: 'user-ethio1', username: 'Takashi_B', email: 'takashi@tokyobingo.jp', balance: 500 },
      'user-ethio2': { id: 'user-ethio2', username: 'Sakura_Rider', email: 'sakura@tokyobingo.jp', balance: 120 },
      'user-ethio3': { id: 'user-ethio3', username: 'Yuki_Chan', email: 'yuki@tokyobingo.jp', balance: 800 },
      'user-ethio4': { id: 'user-ethio4', username: 'Hiro_77', email: 'hiro@tokyobingo.jp', balance: 40 },
    };
    this.state.users = users;
    
    // Add some sample mock history
    this.state.history = [
      {
        id: 'hist-1',
        roomId: 'room-20',
        entryFee: 20,
        prizePool: 68, // (4 players * 20) * 0.85
        winnerName: 'Takashi_B',
        drawnCount: 22,
        createdAt: new Date(Date.now() - 3600000).toISOString()
      },
      {
        id: 'hist-2',
        roomId: 'room-50',
        entryFee: 50,
        prizePool: 127.5, // (3 players * 50) * 0.85
        winnerName: 'Yuki_Chan',
        drawnCount: 18,
        createdAt: new Date(Date.now() - 7200000).toISOString()
      }
    ];
  }

  // User Management
  public getUser(id: string): User | undefined {
    return this.state.users[id];
  }

  public getOrCreateUser(id: string, username: string, email: string): User {
    if (!this.state.users[id]) {
      this.state.users[id] = {
        id,
        username: username || `Kenji_${Math.floor(1000 + Math.random() * 9000)}`,
        email: email || `${id}@tokyobingo.jp`,
        balance: 100 // Welcome gift balance (100 ETB)
      };
      this.save();
    }
    return this.state.users[id];
  }

  public getUsers(): User[] {
    return Object.values(this.state.users);
  }

  public updateBalance(userId: string, amount: number): boolean {
    const user = this.getUser(userId);
    if (!user) return false;
    
    if (user.balance + amount < 0) {
      return false; // Insufficient balance
    }
    
    user.balance = parseFloat((user.balance + amount).toFixed(2));
    this.save();
    return true;
  }

  // Room & Card Actions
  public getRooms(): GameRoom[] {
    return Object.values(this.state.rooms);
  }

  public getRoom(id: string): GameRoom | undefined {
    return this.state.rooms[id];
  }

  public createBingoGrid(): BingoGrid {
    const grid: BingoGrid = Array(5).fill(null).map(() => Array(5).fill(null));
    const ranges = [
      { min: 1, max: 15 },   // B
      { min: 16, max: 30 },  // I
      { min: 31, max: 45 },  // N
      { min: 46, max: 60 },  // G
      { min: 61, max: 75 }   // O
    ];

    for (let col = 0; col < 5; col++) {
      const { min, max } = ranges[col];
      const numbers: number[] = [];
      for (let i = min; i <= max; i++) numbers.push(i);
      
      // Shuffle range
      for (let i = numbers.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
      }

      // Pick top 5
      const colNumbers = numbers.slice(0, 5);
      for (let row = 0; row < 5; row++) {
        if (col === 2 && row === 2) {
          grid[row][col] = 'FREE';
        } else {
          grid[row][col] = colNumbers[row];
        }
      }
    }
    return grid;
  }

  public getPreMadeGrid(cardIndex: number): BingoGrid {
    const grid: BingoGrid = Array(5).fill(null).map(() => Array(5).fill(null));
    const ranges = [
      { min: 1, max: 15 },   // B
      { min: 16, max: 30 },  // I
      { min: 31, max: 45 },  // N
      { min: 46, max: 60 },  // G
      { min: 61, max: 75 }   // O
    ];

    for (let col = 0; col < 5; col++) {
      const { min, max } = ranges[col];
      const numbers: number[] = [];
      for (let i = min; i <= max; i++) numbers.push(i);
      
      // Seeded stable shuffle using cardIndex as a base
      let seed = cardIndex * 719 + col * 123;
      for (let i = numbers.length - 1; i > 0; i--) {
        seed = (seed * 9301 + 49297) % 233280;
        const j = Math.floor((seed / 233280) * (i + 1));
        [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
      }

      const colNumbers = numbers.slice(0, 5);
      for (let row = 0; row < 5; row++) {
        if (col === 2 && row === 2) {
          grid[row][col] = 'FREE';
        } else {
          grid[row][col] = colNumbers[row];
        }
      }
    }
    return grid;
  }

  public joinRoom(userId: string, roomId: string, selectedCards?: number[]): { success: boolean; error?: string } {
    const room = this.getRoom(roomId);
    if (!room) return { success: false, error: 'Room not found' };
    
    if (room.state !== 'LOBBY') {
      return { success: false, error: 'Game already started in this room' };
    }

    if (room.players.includes(userId)) {
      return { success: true }; // Already in room
    }

    // Deduct entry fee
    const success = this.updateBalance(userId, -room.entryFee);
    if (!success) {
      return { success: false, error: 'Insufficient wallet balance' };
    }

    room.players.push(userId);
    // Recalculate Prize Pool = Total fees * 0.85
    room.prizePool = parseFloat((room.players.length * room.entryFee * 0.85).toFixed(2));

    // Generate BINGO card for this user in this room
    if (!this.state.cards[roomId]) {
      this.state.cards[roomId] = {};
    }

    const cardsToUse = (selectedCards && selectedCards.length > 0)
      ? selectedCards.slice(0, 2)
      : [Math.floor(Math.random() * 50) + 1];

    const idx = cardsToUse[0];
    const grid = this.getPreMadeGrid(idx);
    const markedGrid = Array(5).fill(null).map(() => Array(5).fill(false));
    markedGrid[2][2] = true; // FREE space marked automatically

    const bingoCard: BingoCard & { cardIndex?: number; cardIndex2?: number; grid2?: BingoGrid; markedGrid2?: boolean[][] } = {
      userId,
      roomId,
      grid,
      markedGrid,
      cardIndex: idx
    };

    if (cardsToUse.length > 1) {
      const idx2 = cardsToUse[1];
      const grid2 = this.getPreMadeGrid(idx2);
      const markedGrid2 = Array(5).fill(null).map(() => Array(5).fill(false));
      markedGrid2[2][2] = true; // FREE space marked automatically
      bingoCard.grid2 = grid2;
      bingoCard.markedGrid2 = markedGrid2;
      bingoCard.cardIndex2 = idx2;
    }

    this.state.cards[roomId][userId] = bingoCard as any;

    // If we have at least 2 players joined (including simulated players), start transition
    if (room.players.length >= 2 && room.countdown > 15) {
      room.countdown = 15; // Speed up countdown when crowd gathers
    }

    this.save();
    return { success: true };
  }

  public getPlayerCard(roomId: string, userId: string): BingoCard | undefined {
    let card = this.state.cards[roomId]?.[userId];
    if (!card) {
      // Create a spectator-only temporary card in-memory so they can see the grid and play along!
      const grid = this.createBingoGrid();
      const markedGrid = Array(5).fill(null).map(() => Array(5).fill(false));
      markedGrid[2][2] = true; // FREE space marked automatically
      
      const room = this.getRoom(roomId);
      if (room) {
        for (let r = 0; r < 5; r++) {
          for (let c = 0; c < 5; c++) {
            const val = grid[r][c];
            if (val !== 'FREE' && room.drawnNumbers.includes(val)) {
              markedGrid[r][c] = true;
            }
          }
        }
      }
      
      card = {
        userId,
        roomId,
        grid,
        markedGrid
      };
    }
    return card;
  }

  // Server-Authoritative Draw Call
  public drawNumber(roomId: string): number | null {
    const room = this.getRoom(roomId);
    if (!room || room.state !== 'PLAYING') return null;

    // Build pool of remaining numbers
    const allNumbers = Array.from({ length: 75 }, (_, i) => i + 1);
    const available = allNumbers.filter(n => !room.drawnNumbers.includes(n));

    if (available.length === 0) {
      return null;
    }

    const randomIndex = Math.floor(Math.random() * available.length);
    const num = available[randomIndex];

    room.drawnNumbers.push(num);
    room.luckyNumber = num;
    this.save();

    return num;
  }

  // Validation
  public verifyBingo(roomId: string, userId: string): { success: boolean; reason?: string } {
    const room = this.getRoom(roomId);
    if (!room) return { success: false, reason: 'Room not found' };
    if (room.state !== 'PLAYING') return { success: false, reason: 'Room is not in active session' };

    const card = this.getPlayerCard(roomId, userId);
    if (!card) return { success: false, reason: 'Bingo card not found' };

    // Fill positions against drawn numbers (security check)
    const isDrawn = (val: number | 'FREE') => {
      if (val === 'FREE') return true;
      return room.drawnNumbers.includes(val);
    };

    const checkGridWin = (g: BingoGrid): boolean => {
      const board: boolean[][] = Array(5).fill(null).map(() => Array(5).fill(false));
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          board[r][c] = isDrawn(g[r][c]);
        }
      }

      let hasWon = false;

      // Check rows
      for (let r = 0; r < 5; r++) {
        if (board[r].every(v => v)) hasWon = true;
      }

      // Check columns
      for (let c = 0; c < 5; c++) {
        let colWin = true;
        for (let r = 0; r < 5; r++) {
          if (!board[r][c]) colWin = false;
        }
        if (colWin) hasWon = true;
      }

      // Check diagonal 1
      let d1 = true;
      for (let i = 0; i < 5; i++) {
        if (!board[i][i]) d1 = false;
      }
      if (d1) hasWon = true;

      // Check diagonal 2
      let d2 = true;
      for (let i = 0; i < 5; i++) {
        if (!board[4 - i][i]) d2 = false;
      }
      if (d2) hasWon = true;

      // Check custom pattern: Two Diagonal Corners (all 4 outer corners are marked)
      if (board[0][0] && board[0][4] && board[4][0] && board[4][4]) {
        hasWon = true;
      }

      return hasWon;
    };

    let wins = checkGridWin(card.grid);
    if (!wins && (card as any).grid2) {
      wins = checkGridWin((card as any).grid2);
    }

    if (!wins) {
      return { success: false, reason: 'No completed horizontal, vertical, diagonal line, or Two Diagonal Corners pattern detected based on actual drawn numbers.' };
    }

    // Award winner
    const user = this.getUser(userId);
    const prize = room.prizePool;
    if (user) {
      this.updateBalance(userId, prize);
      room.winnerId = userId;
      room.winnerName = user.username;
    }

    room.state = 'FINISHED';

    // Log to history
    const historyEntry: GameHistoryEntry = {
      id: `hist-${Date.now()}`,
      roomId: room.id,
      entryFee: room.entryFee,
      prizePool: room.prizePool,
      winnerName: room.winnerName || 'Unknown',
      drawnCount: room.drawnNumbers.length,
      createdAt: new Date().toISOString()
    };
    this.state.history.unshift(historyEntry);
    this.save();

    return { success: true };
  }

  // Backends resets or simulations
  public forceResetRoom(roomId: string) {
    const room = this.getRoom(roomId);
    if (!room) return;

    room.state = 'LOBBY';
    room.players = [];
    room.drawnNumbers = [];
    room.luckyNumber = undefined;
    room.prizePool = 0;
    room.countdown = 30;
    room.winnerId = undefined;
    room.winnerName = undefined;

    if (this.state.cards[roomId]) {
      this.state.cards[roomId] = {};
    }

    // Spawn some mock players to populate lobby
    const count = Math.floor(Math.random() * 3) + 1; // 1-3 bots
    const botIds = ['user-ethio1', 'user-ethio2', 'user-ethio3', 'user-ethio4'];
    
    // Pick random bots
    const shuffled = [...botIds].sort(() => 0.5 - Math.random());
    for (let i = 0; i < count; i++) {
      const botId = shuffled[i];
      const bot = this.getUser(botId);
      if (bot && bot.balance >= room.entryFee) {
        room.players.push(botId);
        this.updateBalance(botId, -room.entryFee);
        
        // Generate card for bot
        if (!this.state.cards[roomId]) this.state.cards[roomId] = {};
        this.state.cards[roomId][botId] = {
          userId: botId,
          roomId: room.id,
          grid: this.createBingoGrid(),
          markedGrid: Array(5).fill(null).map(() => Array(5).fill(false))
        };
        this.state.cards[roomId][botId].markedGrid[2][2] = true;
      }
    }

    room.prizePool = parseFloat((room.players.length * room.entryFee * 0.85).toFixed(2));
    this.save();
  }

  // Transactions: Deposit
  public createDeposit(userId: string, amount: number, isLive: boolean): Deposit {
    const txRef = `BINGO-TX-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const deposit: Deposit = {
      id: `dep-${Date.now()}`,
      userId,
      amount,
      txRef,
      status: 'PENDING',
      paymentMethod: isLive ? 'CHAPA_LIVE' : 'CHAPA_SIMULATOR',
      createdAt: new Date().toISOString()
    };
    this.state.deposits.unshift(deposit);
    this.save();
    return deposit;
  }

  public getDepositByRef(txRef: string): Deposit | undefined {
    return this.state.deposits.find(d => d.txRef === txRef);
  }

  public finalizeDeposit(txRef: string, status: string): boolean {
    const deposit = this.getDepositByRef(txRef);
    if (!deposit || deposit.status !== 'PENDING') return false;

    const lowerStatus = status.toLowerCase();
    if (lowerStatus === 'success' || lowerStatus === 'completed') {
      deposit.status = 'completed';
      this.updateBalance(deposit.userId, deposit.amount);
    } else {
      deposit.status = 'FAILED';
    }
    this.save();
    return true;
  }

  public getDeposits(userId: string): Deposit[] {
    return this.state.deposits.filter(d => d.userId === userId);
  }

  // Transactions: Withdrawal
  public createWithdrawal(
    userId: string, 
    amount: number, 
    bankName: string, 
    accountNumber: string, 
    accountHolderName: string
  ): { success: boolean; withdrawal?: Withdrawal; error?: string } {
    const user = this.getUser(userId);
    if (!user) return { success: false, error: 'User not found' };

    if (user.balance < amount) {
      return { success: false, error: 'Insufficient wallet balance' };
    }

    // Deduct immediately (hold for withdrawal)
    this.updateBalance(userId, -amount);

    const withdrawal: Withdrawal = {
      id: `with-${Date.now()}`,
      userId,
      amount,
      bankName,
      accountNumber,
      accountHolderName,
      status: 'PENDING',
      createdAt: new Date().toISOString()
    };

    this.state.withdrawals.unshift(withdrawal);
    this.save();
    return { success: true, withdrawal };
  }

  public approveWithdrawal(id: string): boolean {
    const withdrawal = this.state.withdrawals.find(w => w.id === id);
    if (!withdrawal || withdrawal.status !== 'PENDING') return false;

    withdrawal.status = 'APPROVED';
    this.save();
    return true;
  }

  public rejectWithdrawal(id: string): boolean {
    const withdrawal = this.state.withdrawals.find(w => w.id === id);
    if (!withdrawal || withdrawal.status !== 'PENDING') return false;

    withdrawal.status = 'REJECTED';
    // Return the money to the player's wallet
    this.updateBalance(withdrawal.userId, withdrawal.amount);
    this.save();
    return true;
  }

  public getWithdrawals(userId: string): Withdrawal[] {
    return this.state.withdrawals.filter(w => w.userId === userId);
  }

  public getAllWithdrawals(): Withdrawal[] {
    return this.state.withdrawals;
  }

  public getHistory(): GameHistoryEntry[] {
    return this.state.history;
  }

  public isTelebirrTxIdUsed(txId: string): boolean {
    if (!this.state.verifiedTelebirrTxIds) {
      this.state.verifiedTelebirrTxIds = [];
    }
    return this.state.verifiedTelebirrTxIds.includes(txId.toUpperCase());
  }

  public registerTelebirrTxId(txId: string): void {
    if (!this.state.verifiedTelebirrTxIds) {
      this.state.verifiedTelebirrTxIds = [];
    }
    const cleanId = txId.toUpperCase();
    if (!this.state.verifiedTelebirrTxIds.includes(cleanId)) {
      this.state.verifiedTelebirrTxIds.push(cleanId);
      this.save();
    }
  }
}

export const db = new DatabaseManager();
