import { useState, useEffect, useRef, FormEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import confetti from 'canvas-confetti';
import { 
  Coins, 
  Wallet, 
  User, 
  Crown, 
  ArrowLeft, 
  CheckCircle, 
  AlertCircle, 
  X, 
  Volume2, 
  VolumeX, 
  Play, 
  LogOut, 
  CreditCard, 
  Sparkles, 
  Check, 
  TrendingUp,
  Sliders,
  DollarSign,
  HelpCircle,
  Menu,
  Copy
} from 'lucide-react';
import { GameRoom, BingoCard, Deposit, Withdrawal, GameHistoryEntry, User as UserType } from './types';

// Seeded pre-made card generator identical to server
function getPreMadeGrid(cardIndex: number): (number | 'FREE')[][] {
  const grid: (number | 'FREE')[][] = Array(5).fill(null).map(() => Array(5).fill(null));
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

// Translate numbers to Amharic words for the auditory caller
const numberToAmharicWord = (num: number): string => {
  const ones = ['', 'አንድ', 'ሁለት', 'ሶስት', 'አራት', 'አምስት', 'ስድስት', 'ሰባት', 'ስምንት', 'ዘጠኝ'];
  if (num < 10) return ones[num] || num.toString();
  if (num === 10) return 'አስር';
  if (num < 20) {
    return 'አስራ ' + ones[num - 10];
  }
  const ten = Math.floor(num / 10) * 10;
  const rem = num % 10;
  const tenWords: Record<number, string> = {
    20: 'ሃያ',
    30: 'ሰላሳ',
    40: 'አርባ',
    50: 'ሃምሳ',
    60: 'ስልሳ',
    70: 'ሰባ'
  };
  const prefix = tenWords[ten] || '';
  if (rem === 0) return prefix;
  return prefix + ' ' + ones[rem];
};

export default function App() {
  // Session Persistence & Authentication Setup
  const [currentScreen, setCurrentScreen] = useState<'AUTH' | 'LOBBY' | 'CARD_STORE' | 'GAME'>(() => {
    const savedPhone = localStorage.getItem('tokyo_bingo_phone');
    return savedPhone ? 'LOBBY' : 'AUTH';
  });

  // Simple clean registration states
  const [authMode, setAuthMode] = useState<'LOGIN' | 'SIGNUP'>('SIGNUP');
  const [phone, setPhone] = useState(() => localStorage.getItem('tokyo_bingo_phone') || '');
  const [username, setUsername] = useState(() => localStorage.getItem('tokyo_bingo_username') || '');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  // Derived user configurations
  const userId = phone ? `usr-${phone.replace(/\D/g, '')}` : 'guest';
  const email = phone ? `${phone}@tokyobingo.jp` : 'guest@tokyobingo.jp';

  // Backend Sync State
  const [userProfile, setUserProfile] = useState<UserType | null>(null);
  const [lobbyRooms, setLobbyRooms] = useState<GameRoom[]>([]);
  const [winHistory, setWinHistory] = useState<GameHistoryEntry[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [currentRoom, setCurrentRoom] = useState<GameRoom | null>(null);
  const [playerCard, setPlayerCard] = useState<BingoCard | null>(null);

  // Dual matrix stamping tracking state
  const [localMarked1, setLocalMarked1] = useState<boolean[][]>(() => 
    Array(5).fill(null).map(() => Array(5).fill(false))
  );
  const [localMarked2, setLocalMarked2] = useState<boolean[][]>(() => 
    Array(5).fill(null).map(() => Array(5).fill(false))
  );

  // WebSocket Connection State
  const [socketConnected, setSocketConnected] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  // sound preference
  const [soundEnabled, setSoundEnabled] = useState(true);

  // 1 or 2 Card store selection states
  const [selectedRoom, setSelectedRoom] = useState<GameRoom | null>(null);
  const [selectedCartellas, setSelectedCartellas] = useState<number[]>([]);
  const [previewCartella, setPreviewCartella] = useState<number | null>(1);

  // Compact Ledger drawers & notifications
  const [showWalletDrawer, setShowWalletDrawer] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [notification, setNotification] = useState<{ text: string; error?: boolean } | null>(null);

  // Payment states
  const [depositAmount, setDepositAmount] = useState('100');
  const [paymentMethod, setPaymentMethod] = useState<'CHAPA_SIMULATOR' | 'CHAPA_LIVE' | 'TELEBIRR_MANUAL'>('CHAPA_SIMULATOR');
  const [telebirrSMS, setTelebirrSMS] = useState('');
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('100');
  const [withdrawBank, setWithdrawBank] = useState('Telebirr');
  const [withdrawAccNo, setWithdrawAccNo] = useState('');
  const [withdrawAccHolder, setWithdrawAccHolder] = useState('');
  const [payoutLoading, setPayoutLoading] = useState(false);
  const [txMessage, setTxMessage] = useState<{ type: 'success' | 'fail'; text: string } | null>(null);

  // Local device simulator support
  const [simulatorInfo, setSimulatorInfo] = useState<{ txRef: string; amount: number } | null>(null);

  // System voices triggering
  const announceSound = (num: number) => {
    if (!soundEnabled) return;
    try {
      const amharicText = numberToAmharicWord(num);
      const speech = new SpeechSynthesisUtterance();
      speech.text = amharicText;
      speech.lang = 'am-ET';
      speech.rate = 0.85;
      speech.volume = 1.0;
      
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(speech);
    } catch (e) {
      console.warn('Amharic speech engine failed:', e);
    }
  };

  // 1. Authenticate user registration or login
  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const cleanPhone = phone.trim();
    const cleanUser = username.trim();
    const cleanPass = password.trim();

    if (!cleanPhone || cleanPhone.length < 9) {
      setAuthError('የስልክ ቁጥር በትክክል ያስገቡ (Enter a valid 9+ digit phone number)');
      return;
    }
    if (authMode === 'SIGNUP' && !cleanUser) {
      setAuthError('እባክዎ የተጠቃሚ ስም ያስገቡ (Please enter a username)');
      return;
    }
    if (!cleanPass) {
      setAuthError('እባክዎ የይለፍ ቃል ያስገቡ (Please enter a password)');
      return;
    }

    // Save user credentials locally
    localStorage.setItem('tokyo_bingo_phone', cleanPhone);
    const finalUsername = cleanUser || `Player_${cleanPhone.slice(-4)}`;
    localStorage.setItem('tokyo_bingo_username', finalUsername);
    localStorage.setItem('tokyo_bingo_email', `${cleanPhone}@tokyobingo.jp`);

    // Persist login password mappings locally for secure simulator logins
    localStorage.setItem(`tokyo_pass_${cleanPhone}`, cleanPass);

    setUsername(finalUsername);
    setPhone(cleanPhone);

    // Call /api/me to register/create user on standard backend
    const computedId = `usr-${cleanPhone.replace(/\D/g, '')}`;
    const computedEmail = `${cleanPhone}@tokyobingo.jp`;
    try {
      const res = await fetch(`/api/me?userId=${computedId}&username=${encodeURIComponent(finalUsername)}&email=${encodeURIComponent(computedEmail)}`);
      if (res.ok) {
        const profile = await res.json();
        setUserProfile(profile);
        setCurrentScreen('LOBBY');
        setNotification({ text: `እንኳን ደህና መጡ ${finalUsername}! Welcome to Tokyo Bingo!` });
      } else {
        setAuthError('Authentication server lookup failed.');
      }
    } catch (err) {
      console.error(err);
      setAuthError('Cannot bind user connection to the server.');
    }
  };

  // Sign out user cleanly
  const handleLogout = () => {
    localStorage.removeItem('tokyo_bingo_phone');
    localStorage.removeItem('tokyo_bingo_username');
    localStorage.removeItem('tokyo_bingo_email');
    setPhone('');
    setUsername('');
    setUserProfile(null);
    setCurrentScreen('AUTH');
  };

  // Fetch current user wallet details
  const fetchUserProfile = async () => {
    if (!phone) return;
    const computedId = `usr-${phone.replace(/\D/g, '')}`;
    const computedEmail = `${phone}@tokyobingo.jp`;
    const computedName = username || localStorage.getItem('tokyo_bingo_username') || `Player_${phone.slice(-4)}`;
    try {
      const res = await fetch(`/api/me?userId=${computedId}&username=${encodeURIComponent(computedName)}&email=${encodeURIComponent(computedEmail)}`);
      if (res.ok) {
        const u = await res.json();
        setUserProfile(u);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // WebSockets synchronization
  useEffect(() => {
    if (currentScreen === 'AUTH' || !phone) return;

    let ws: WebSocket;
    let reconnectTimeout: any;

    const connectWS = () => {
      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProtocol}//${window.location.host}/ws`;
      
      ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      setIsReconnecting(false);

      ws.onopen = () => {
        setSocketConnected(true);
        if (activeRoomId) {
          ws.send(JSON.stringify({ type: 'SUBSCRIBE_ROOM', userId, roomId: activeRoomId }));
        } else {
          ws.send(JSON.stringify({ type: 'SUBSCRIBE_LOBBY', userId }));
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          
          if (msg.type === 'LOBBY_UPDATE') {
            setLobbyRooms(msg.rooms);
            setWinHistory(msg.history);
          } else if (msg.type === 'ROOM_UPDATE') {
            const numAdded = msg.room?.drawnNumbers?.length || 0;
            const prevNum = currentRoom?.drawnNumbers?.length || 0;
            
            // Speak called number if a new one is added
            if (numAdded > prevNum && msg.room?.luckyNumber) {
              announceSound(msg.room.luckyNumber);
            }

            setCurrentRoom(msg.room);
            setPlayerCard(msg.card);
            
            if (msg.card) {
              if (msg.card.markedGrid) {
                setLocalMarked1(msg.card.markedGrid);
              }
              if (msg.card.markedGrid2) {
                setLocalMarked2(msg.card.markedGrid2);
              } else {
                setLocalMarked2(Array(5).fill(null).map(() => Array(5).fill(false)));
              }
            }
            
            if (typeof msg.balance === 'number') {
              setUserProfile(prev => prev ? { ...prev, balance: msg.balance } : null);
            }
          }
        } catch (err) {
          console.error('Error parsing WS message:', err);
        }
      };

      ws.onclose = () => {
        setSocketConnected(false);
        setIsReconnecting(true);
        reconnectTimeout = setTimeout(connectWS, 3000);
      };

      ws.onerror = (e) => {
        console.warn('WebSocket dynamic error:', e);
        ws.close();
      };
    };

    connectWS();

    return () => {
      if (ws) ws.close();
      clearTimeout(reconnectTimeout);
    };
  }, [currentScreen, activeRoomId, phone]);

  // Execute initial checks and parse URL
  useEffect(() => {
    fetchUserProfile();

    const params = new URLSearchParams(window.location.search);
    const simParam = params.get('simulate_deposit');
    const txRefParam = params.get('tx_ref');
    const amountParam = params.get('amount');

    if (simParam === 'true' && txRefParam && amountParam) {
      setSimulatorInfo({
        txRef: txRefParam,
        amount: parseFloat(amountParam)
      });
      setShowWalletDrawer(true);
    }

    if (txRefParam && !simParam) {
      setNotification({ text: `Chapa Payment verification pending with Ref: ${txRefParam}` });
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  // Enter card store for a specific room selection
  const handleSelectRoomInit = (room: GameRoom) => {
    setSelectedRoom(room);
    setSelectedCartellas([]);
    setCurrentScreen('CARD_STORE');
  };

  // Toggle selection on a card
  const handleCartellaToggle = (index: number) => {
    let nextCartellas = [...selectedCartellas];
    if (nextCartellas.includes(index)) {
      nextCartellas = nextCartellas.filter(i => i !== index);
    } else {
      if (nextCartellas.length >= 2) {
        // Strict limit: cannot select more than 2, replace oldest or notify
        nextCartellas.shift();
      }
      nextCartellas.push(index);
    }
    setSelectedCartellas(nextCartellas);
  };

  // Complete Buy-In Selection and Proceed to Live Room
  const handleConfirmCartellasEnter = async () => {
    if (!selectedRoom || selectedCartellas.length === 0) return;
    
    const entryFeeTotal = selectedRoom.entryFee;
    if (userProfile && userProfile.balance < entryFeeTotal) {
      setNotification({ 
        text: `በቂ ሂሳብ የሎትም። እባክዎ አስቀድመው ሒሳብ ያስገቡ (Insufficient balance. Total Fee: ${entryFeeTotal} ETB)`, 
        error: true 
      });
      setShowWalletDrawer(true);
      return;
    }

    try {
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          userId, 
          roomId: selectedRoom.id, 
          selectedCards: selectedCartellas 
        })
      });

      const body = await res.json();
      if (!res.ok) {
        setNotification({ text: body.error || 'Cartella buy-in failed.', error: true });
        return;
      }

      setActiveRoomId(selectedRoom.id);
      setCurrentScreen('GAME');
      setNotification({ text: `🎉 ክፍል ${selectedRoom.name} በ${selectedCartellas.length} ካርቴላ በትክክል ተቀላቅለዋል!` });
      fetchUserProfile();
    } catch (err: any) {
      setNotification({ text: err.toString(), error: true });
    }
  };

  // Leave active game room and return to Lobby
  const handleLeaveGame = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'LEAVE_ROOM', userId }));
    }
    setActiveRoomId(null);
    setCurrentRoom(null);
    setPlayerCard(null);
    setCurrentScreen('LOBBY');
    fetchUserProfile();
  };

  // Stamp number matching on active chosen grids
  const handleCellClickAndMark = (cardNum: 1 | 2, row: number, col: number) => {
    if (!currentRoom || currentRoom.state !== 'PLAYING') return;
    if (!playerCard) return;

    const currentGrid = cardNum === 1 ? playerCard.grid : playerCard.grid2;
    if (!currentGrid) return;

    const cellVal = currentGrid[row][col];
    if (cellVal === 'FREE') return;

    // Check if called on serve
    if (!currentRoom.drawnNumbers.includes(cellVal)) {
      setNotification({ text: `${cellVal} ገና አልተጠራም! (Wait for number ${cellVal} to be drawn)`, error: true });
      return;
    }

    // Update locally
    if (cardNum === 1) {
      const next1 = [...localMarked1];
      next1[row][col] = true;
      setLocalMarked1(next1);
    } else {
      const next2 = [...localMarked2];
      next2[row][col] = true;
      setLocalMarked2(next2);
    }

    // dispatch WebSocket state trace
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'MARK_NUMBER',
        roomId: currentRoom.id,
        userId,
        row,
        col,
        cardNum
      }));
    }
  };

  // Manually Secure BINGO claim check
  const handleClaimBingo = async () => {
    if (!currentRoom || !activeRoomId) return;

    try {
      const res = await fetch('/api/rooms/bingo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, roomId: activeRoomId })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setNotification({ text: '🎉 ቢንጎ ተረጋግጧል! ሽልማቱ ወደ ሂሳብዎ ገብቷል! BINGO APPROVED!' });
        fetchUserProfile();
      } else {
        setNotification({ text: data.error || 'Check failed. Verify all drawn numbers match.', error: true });
      }
    } catch (e: any) {
      setNotification({ text: 'Network Timeout ' + e.toString(), error: true });
    }
  };

  // Skip Lobby countdown helper (Testing Bypass)
  const handleInstantStartBypass = async () => {
    if (!activeRoomId) return;
    try {
      const res = await fetch('/api/rooms/start-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: activeRoomId })
      });
      if (res.ok) {
        setNotification({ text: '⚡ testing bypass: match triggered instantly!' });
      }
    } catch (e) {
      console.warn(e);
    }
  };

  // Initiate Financial Deposit
  const handleDepositInitiate = async (e: FormEvent) => {
    e.preventDefault();
    setPayoutLoading(true);
    setTxMessage(null);

    const amt = parseFloat(depositAmount);
    if (isNaN(amt) || amt < 10) {
      setTxMessage({ type: 'fail', text: 'Minimum deposit is 10 ETB' });
      setPayoutLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/payments/deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          amount: amt,
          paymentMethod,
          email,
          firstName: username.split('_')[0]
        })
      });

      const body = await res.json();
      if (!res.ok) {
        setTxMessage({ type: 'fail', text: body.error || 'Server rejected transaction initiation.' });
        return;
      }

      if (body.checkoutUrl) {
        setTxMessage({ type: 'success', text: 'Success! Redirecting to Chapa billing Gateway...' });
        setTimeout(() => {
          window.location.href = body.checkoutUrl;
        }, 1000);
      }
    } catch (err: any) {
      setTxMessage({ type: 'fail', text: 'Network error: ' + err.toString() });
    } finally {
      setPayoutLoading(false);
    }
  };

  // Submit Telebirr Manual SMS text to backend for validation and crediting
  const handleTelebirrManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!telebirrSMS.trim()) {
      setTxMessage({ type: 'fail', text: 'እባክዎ መጀመሪያ የቴሌብር SMS ጽሑፍ ያስገቡ::' });
      return;
    }

    setPayoutLoading(true);
    setTxMessage(null);

    try {
      const res = await fetch('/api/payments/telebirr-manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          smsText: telebirrSMS
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setTxMessage({ type: 'fail', text: data.error || 'ክፍያውን ማረጋገጥ አልተቻለም።' });
        return;
      }

      // Success animation with confetti
      confetti({
        particleCount: 150,
        spread: 85,
        origin: { y: 0.6 }
      });

      setTxMessage({
        type: 'success',
        text: `ክፍያዎ በተሳካ ሁኔታ ተረጋግጧል! ${data.amount} ETB በኪስዎ ውስጥ ገቢ ሆኗል::`
      });

      // Clear the text area & refresh wallet instantly
      setTelebirrSMS('');
      fetchUserProfile();

    } catch (err: any) {
      setTxMessage({ type: 'fail', text: 'የመረብ ግንኙነት ችግር አጋጥሟል: ' + err.toString() });
    } finally {
      setPayoutLoading(false);
    }
  };

  // Copy telebirr payment receiver phone number to user clipboard
  const handleCopyNumber = () => {
    try {
      navigator.clipboard.writeText('0922958613');
      setCopiedPhone(true);
      setTimeout(() => {
        setCopiedPhone(false);
      }, 2000);
    } catch (err) {
      console.warn('Clipboard copy failed:', err);
    }
  };

  // Local sandbox simulator helper
  const handleSimulatorApproval = async (status: 'SUCCESS' | 'CANCEL') => {
    if (!simulatorInfo) return;
    if (status === 'CANCEL') {
      setNotification({ text: 'Simulated payment was cancelled.', error: true });
      setSimulatorInfo(null);
      window.history.replaceState({}, document.title, window.location.pathname);
      return;
    }

    try {
      const res = await fetch('/api/webhook/chapa-simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tx_ref: simulatorInfo.txRef, status: 'SUCCESS' })
      });
      if (res.ok) {
        setNotification({ text: `🎉 Sim: Successfully deposited ${simulatorInfo.amount} ETB!` });
        setSimulatorInfo(null);
        window.history.replaceState({}, document.title, window.location.pathname);
        fetchUserProfile();
      } else {
        setNotification({ text: 'Simulation reference failed or expired.', error: true });
      }
    } catch (e: any) {
      setNotification({ text: e.toString(), error: true });
    }
  };

  // Submit withdrawal request 
  const handleWithdrawalRequest = async (e: FormEvent) => {
    e.preventDefault();
    setTxMessage(null);

    const amt = parseFloat(withdrawAmount);
    if (isNaN(amt) || amt < 50) {
      setTxMessage({ type: 'fail', text: 'Minimum withdrawal is 50 ETB.' });
      return;
    }

    if (userProfile && userProfile.balance < amt) {
      setTxMessage({ type: 'fail', text: `Insufficient balance. Available: ${userProfile.balance} ETB` });
      return;
    }

    if (!withdrawAccNo || !withdrawAccHolder) {
      setTxMessage({ type: 'fail', text: 'Fill out recipient account holder credentials.' });
      return;
    }

    setPayoutLoading(true);
    try {
      const res = await fetch('/api/withdrawals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          amount: amt,
          bankName: withdrawBank,
          accountNumber: withdrawAccNo,
          accountHolderName: withdrawAccHolder
        })
      });

      const body = await res.json();
      if (res.ok) {
        setTxMessage({ type: 'success', text: `Successfully registered withdrawal of ${amt} ETB. Pending Admin review.` });
        fetchUserProfile();
        setWithdrawAccNo('');
        setWithdrawAccHolder('');
      } else {
        setTxMessage({ type: 'fail', text: body.error || 'Failed withdrawing.' });
      }
    } catch (err: any) {
      setTxMessage({ type: 'fail', text: err.toString() });
    } finally {
      setPayoutLoading(false);
    }
  };

  // Determine local bingo win state for flashing crown button
  const getSimulatedWinState = (): { won: boolean; type?: string } => {
    const checkWinMatrix = (marked: boolean[][]): boolean => {
      // Rows
      for (let r = 0; r < 5; r++) {
        if (marked[r].every(v => v)) return true;
      }
      // Cols
      for (let c = 0; c < 5; c++) {
        let colWin = true;
        for (let r = 0; r < 5; r++) {
          if (!marked[r][c]) colWin = false;
        }
        if (colWin) return true;
      }
      // Diags
      let d1 = true, d2 = true;
      for (let i = 0; i < 5; i++) {
        if (!marked[i][i]) d1 = false;
        if (!marked[4 - i][i]) d2 = false;
      }
      if (d1 || d2) return true;
      // 4 Corners
      if (marked[0][0] && marked[0][4] && marked[4][0] && marked[4][4]) {
        return true;
      }
      return false;
    };

    if (localMarked1 && checkWinMatrix(localMarked1)) {
      return { won: true, type: 'Card #1 Complete' };
    }
    if (playerCard?.grid2 && localMarked2 && checkWinMatrix(localMarked2)) {
      return { won: true, type: 'Card #2 Complete' };
    }
    return { won: false };
  };

  const winStatus = getSimulatedWinState();

  return (
    <div className="min-h-screen bg-[#070709] text-slate-100 font-sans selection:bg-[#fd1d1d]/30 selection:text-white flex flex-col relative overflow-x-hidden antialiased">
      
      {/* Background Decorative Neon Orbs */}
      <div className="absolute top-[-10%] left-[-15%] w-[45vw] h-[45vw] bg-rose-900/10 rounded-full blur-[120px] pointer-events-none"></div>
      <div className="absolute bottom-[-5%] right-[-10%] w-[40vw] h-[40vw] bg-amber-900/10 rounded-full blur-[120px] pointer-events-none"></div>

      {/* Floating System Notification */}
      <AnimatePresence>
        {notification && (
          <motion.div 
            initial={{ opacity: 0, y: -40, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95, y: -20 }}
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 w-full max-w-sm sm:max-w-md mx-auto px-4 pointer-events-none`}
          >
            <div className={`p-4 rounded-2xl flex items-start gap-3 backdrop-blur-xl border shadow-2xl pointer-events-auto ${
              notification.error 
                ? 'bg-red-950/90 border-red-500/30 text-red-300 shadow-red-500/10' 
                : 'bg-emerald-950/90 border-emerald-500/30 text-emerald-300 shadow-emerald-500/10'
            }`}>
              {notification.error ? (
                <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-red-400" />
              ) : (
                <CheckCircle className="h-5 w-5 shrink-0 mt-0.5 text-emerald-400" />
              )}
              <div className="flex-1">
                <p className="text-xs sm:text-sm font-medium leading-relaxed">{notification.text}</p>
              </div>
              <button 
                onClick={() => setNotification(null)}
                className="p-1 rounded-lg hover:bg-white/5 text-slate-400 hover:text-white transition-colors pointer-events-auto cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* RENDER SCREEN 1: WELCOME & AUTHENTICATION SCREEN */}
      {currentScreen === 'AUTH' && (
        <section className="flex-1 flex flex-col justify-center items-center px-4 py-12 relative z-10" id="screen-welcome-auth">
          <div className="text-center mb-8 relative">
            <div className="inline-block px-3 py-1 bg-gradient-to-r from-red-600/20 to-amber-600/20 border border-red-500/30 rounded-full text-xs font-mono tracking-widest text-red-400 uppercase mb-3 select-none">
              🏮 PREMIUM TOKYO BINGO HUB 🏮
            </div>
            <h1 className="text-5xl sm:text-7xl font-sans tracking-tight text-white mb-2 relative">
              <span className="bg-gradient-to-r from-red-500 via-orange-400 to-amber-400 bg-clip-text text-transparent italic font-black font-mono">
                TOKYO BINGO
              </span>
            </h1>
            <p className="text-sm font-semibold text-slate-400 max-w-sm mx-auto font-mono">
              東京ビンゴ | The Golden Casino Matrix
            </p>
          </div>

          {/* Clean Stunning Sign Up / Login Card */}
          <motion.div 
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md bg-[#0F1014]/60 backdrop-blur-2xl p-8 rounded-3xl border border-white/5 shadow-2xl relative"
          >
            {/* Ambient inner neon glow */}
            <div className="absolute inset-0 bg-gradient-to-b from-red-500/5 to-transparent rounded-3xl pointer-events-none"></div>

            {/* Auth Mode Tabs */}
            <div className="flex gap-1 bg-[#16171D] p-1 rounded-2xl mb-6 border border-white/5 relative z-10">
              <button
                type="button"
                onClick={() => { setAuthMode('SIGNUP'); setAuthError(null); }}
                className={`flex-1 py-3 text-xs uppercase tracking-wider font-bold rounded-xl transition-all cursor-pointer ${
                  authMode === 'SIGNUP' 
                    ? 'bg-gradient-to-r from-red-600 to-orange-600 text-white shadow-lg' 
                    : 'text-slate-400 hover:text-white'
                }`}
                id="tab-auth-signup"
              >
                Sign Up (አዲስ አካውንት)
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode('LOGIN'); setAuthError(null); }}
                className={`flex-1 py-3 text-xs uppercase tracking-wider font-bold rounded-xl transition-all cursor-pointer ${
                  authMode === 'LOGIN' 
                    ? 'bg-gradient-to-r from-red-600 to-orange-600 text-white shadow-lg' 
                    : 'text-slate-400 hover:text-white'
                }`}
                id="tab-auth-login"
              >
                Log In (ግባ)
              </button>
            </div>

            {authError && (
              <div className="mb-4 p-3 bg-red-950/50 border border-red-500/30 rounded-xl flex items-center gap-2 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-5 relative z-10">
              
              {/* Phone input */}
              <div>
                <label className="block text-[10px] uppercase font-mono tracking-widest text-slate-400 mb-1.5 font-bold">
                  Active Phone Number (የስልክ ቁጥር)
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 text-sm font-mono">+251</span>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 9))}
                    placeholder="912345678"
                    maxLength={9}
                    className="w-full bg-[#16171D] border border-white/5 rounded-xl py-3.5 pl-16 pr-4 text-white text-sm font-mono focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500/20 transition-all font-medium placeholder-slate-650"
                    id="input-auth-phone"
                  />
                </div>
              </div>

              {/* Username Input - Only needed for sign up */}
              {authMode === 'SIGNUP' && (
                <div>
                  <label className="block text-[10px] uppercase font-mono tracking-widest text-slate-400 mb-1.5 font-bold">
                    Username (የተጠቃሚ ስም)
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 15))}
                    placeholder="Kenji_Tokyo"
                    className="w-full bg-[#16171D] border border-white/5 rounded-xl py-3.5 px-4 text-white text-sm font-mono focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500/20 transition-all font-medium placeholder-slate-650"
                    id="input-auth-username"
                  />
                </div>
              )}

              {/* Password Input */}
              <div>
                <label className="block text-[10px] uppercase font-mono tracking-widest text-slate-400 mb-1.5 font-bold">
                  Password (የይለፍ ቃል)
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-[#16171D] border border-white/5 rounded-xl py-3.5 px-4 text-white text-sm font-mono focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500/20 transition-all font-medium placeholder-slate-650"
                  id="input-auth-password"
                />
              </div>

              <button
                type="submit"
                className="w-full mt-2 cursor-pointer bg-gradient-to-r from-red-600 via-orange-600 to-amber-600 hover:brightness-110 active:scale-[0.98] transition-all text-white font-mono uppercase text-xs tracking-widest font-black py-4 px-6 rounded-xl shadow-lg shadow-red-500/10"
                id="btn-auth-submit"
              >
                {authMode === 'SIGNUP' ? 'Initialize Account' : 'Authenticate Entry'}
              </button>

            </form>

            <div className="mt-6 text-center">
              <span className="text-[10px] uppercase font-mono text-slate-500 tracking-wider">
                🎁 Includes a 100 ETB complimentary gift for play!
              </span>
            </div>
          </motion.div>
        </section>
      )}

      {/* HEADER SECTION FOR LOGGED IN CHANNELS */}
      {currentScreen !== 'AUTH' && (
        <header className="bg-[#0E0F14]/80 backdrop-blur-xl border-b border-white/5 sticky top-0 z-40 px-4 sm:px-6 py-4">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 bg-gradient-to-r from-red-600 to-amber-500 rounded-xl flex items-center justify-center font-black italic shadow-lg shadow-red-500/10 text-white select-none">
                T
              </div>
              <div>
                <span className="text-md font-bold tracking-tight bg-gradient-to-r from-white to-slate-300 bg-clip-text text-transparent font-mono uppercase">
                  Tokyo Bingo
                </span>
                <span className="block text-[8px] uppercase tracking-widest text-slate-500 font-mono font-bold">
                  東京 | Lobby Portal
                </span>
              </div>
            </div>

            {/* User Wallet Balance and actions */}
            <div className="flex items-center gap-2 sm:gap-4">
              
              {/* Account Quick info */}
              <div className="hidden sm:flex flex-col items-end text-right font-mono">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1">
                  <User className="h-3 w-3 text-red-500" />
                  {username}
                </span>
                <span className="text-[9px] text-slate-500 tracking-widest font-bold">
                  {phone ? `+251 ${phone}` : 'GUEST ID'}
                </span>
              </div>

              {/* Wallet quick summary button */}
              <button
                onClick={() => setShowWalletDrawer(true)}
                className="bg-gradient-to-r from-[#17181F] to-[#121319] hover:brightness-110 active:scale-95 border border-white/5 py-2 px-3 sm:px-4 rounded-xl flex items-center gap-2 sm:gap-3 transition-all cursor-pointer shadow-inner"
                title="Open Wallet Panel"
                id="btn-header-wallet"
              >
                <div className="p-1.5 bg-gradient-to-r from-amber-500 to-yellow-600 rounded-lg text-black">
                  <Wallet className="h-3.5 w-3.5 shrink-0" />
                </div>
                <div className="text-left font-mono">
                  <span className="block text-[8px] uppercase tracking-wider text-slate-500 font-bold">Wallet Cash</span>
                  <span className="text-xs sm:text-sm font-black text-amber-400 tracking-tight">
                    {userProfile ? userProfile.balance.toFixed(2) : '100.00'} <span className="text-[9px] text-[#D4AF37]">ETB</span>
                  </span>
                </div>
              </button>

              {/* Speaker Announcer Mute button */}
              <button
                onClick={() => setSoundEnabled(!soundEnabled)}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                  soundEnabled 
                    ? 'bg-emerald-950/30 border-emerald-500/20 text-emerald-400' 
                    : 'bg-red-950/30 border-red-500/20 text-red-400'
                }`}
                title={soundEnabled ? 'Mute Audio Announcer' : 'Enable Audio Announcer'}
                id="btn-header-mute"
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              {/* Logout button */}
              <button
                onClick={handleLogout}
                className="p-2.5 bg-red-950/10 border border-red-500/10 hover:bg-red-950/30 text-red-400 hover:text-red-300 transition-colors rounded-xl cursor-pointer"
                title="Secure Sign out"
                id="btn-header-logout"
              >
                <LogOut className="h-4 w-4" />
              </button>

            </div>
          </div>
        </header>
      )}

      {/* RENDER SCREEN 2: PREMIUM LOBBY CARTELLA STORE OVERVIEW */}
      {currentScreen === 'LOBBY' && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 relative z-10 flex flex-col gap-8" id="screen-lobby">
          
          {/* Welcome Banner */}
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-gradient-to-r from-[#111218]/90 to-[#0A0A0E]/90 border border-white/5 rounded-2xl p-6 sm:p-8 shadow-xl">
            <div className="max-w-xl">
              <h2 className="text-2xl sm:text-3xl font-black text-white font-mono tracking-tight uppercase mb-2">
                Tokyo Arena Rooms (የክፍል ምርጫ)
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed font-mono">
                Select from our premium live tables. Each room features full automatic sequence generations, dynamic prize pool aggregation, and the standard Amharic Caller!
              </p>
            </div>
            <div className="flex gap-3 shrink-0">
              <button
                onClick={() => setShowHowToPlay(true)}
                className="inline-flex items-center gap-1.5 bg-[#17181F] stroke-slate-400 hover:text-white border border-white/5 text-xs font-mono py-2.5 px-4 rounded-xl cursor-pointer transition-colors"
                id="btn-lobby-how-to"
              >
                <HelpCircle className="h-4 w-4 text-red-500" />
                የአጫዋች መመሪያ (Rules)
              </button>
            </div>
          </div>

          {/* Lobby Rooms Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {lobbyRooms.map((room) => {
              const activeCount = room.players.length;
              const hasCountdown = room.state === 'LOBBY' && activeCount >= 2;

              return (
                <div 
                  key={room.id}
                  className="bg-[#0F1014]/80 backdrop-blur-xl border border-white/5 hover:border-red-500/20 rounded-2xl p-5 flex flex-col justify-between relative overflow-hidden group shadow-lg transition-all hover:-translate-y-1"
                >
                  {/* Glowing card base line */}
                  <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-red-600 via-orange-500 to-amber-500"></div>

                  <div className="mb-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-[10px] uppercase font-mono tracking-widest text-[#D4AF37] bg-amber-500/10 py-1 px-2.5 rounded-full border border-amber-500/20 font-bold">
                        💎 Entry: {room.entryFee} ETB
                      </span>
                      
                      {/* Room Operational State */}
                      {room.state === 'PLAYING' ? (
                        <span className="inline-flex items-center gap-1.5 text-[9px] uppercase font-semibold text-rose-400 bg-rose-500/10 py-1 px-2.5 rounded-full border border-rose-500/20 font-mono animate-pulse">
                          <span>●</span> ACTIVE GAME
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[9px] uppercase font-semibold text-emerald-400 bg-[#0F3521]/40 py-1 px-2.5 rounded-full border border-emerald-500/20 font-mono">
                          <span>●</span> OPEN LOBBY
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-black font-mono text-white group-hover:text-red-400 transition-colors">
                      {room.name}
                    </h3>
                    <p className="text-xs text-slate-500 font-mono mt-1">
                      ID: {room.id.replace('room-', 'Table #00')}
                    </p>
                  </div>

                  {/* Room status figures */}
                  <div className="grid grid-cols-2 gap-3 bg-[#17181F]/60 border border-white/5 rounded-xl p-3 mb-5 text-center font-mono">
                    <div>
                      <span className="block text-[8px] uppercase text-slate-500 font-bold">Active players</span>
                      <span className="text-sm font-black text-slate-200">
                        {activeCount}/12 joined
                      </span>
                    </div>
                    <div>
                      <span className="block text-[8px] uppercase text-slate-500 font-bold">Prize Pool</span>
                      <span className="text-sm font-black text-amber-400 flex items-center justify-center gap-0.5">
                        {room.prizePool.toFixed(1)} <span className="text-[10px] text-[#D4AF37]">ETB</span>
                      </span>
                    </div>
                  </div>

                  {/* Game actions trigger */}
                  <div className="flex items-center gap-2">
                    {room.state === 'PLAYING' ? (
                      <button
                        onClick={() => {
                          setNotification({ text: `Arena active. Please spectate and wait for the lobby to reopen.`, error: true });
                        }}
                        className="w-full py-3 px-4 bg-slate-900 border border-white/5 text-slate-400 font-mono uppercase text-[10px] tracking-widest font-black rounded-xl cursor-not-allowed"
                      >
                        Room In Session
                      </button>
                    ) : (
                      <button
                        onClick={() => handleSelectRoomInit(room)}
                        className="w-full cursor-pointer py-3.5 px-4 bg-gradient-to-r from-red-650 to-orange-650 hover:brightness-110 active:scale-[0.98] transition-all text-white font-mono uppercase text-[11px] tracking-widest font-black rounded-xl shadow-lg shadow-red-600/10 flex items-center justify-center gap-2"
                        id={`btn-join-room-${room.id}`}
                      >
                        <Play className="h-3 w-3 fill-white" />
                        Select Cards & Play
                      </button>
                    )}
                  </div>

                  {/* Countdown speedup alert */}
                  {hasCountdown && (
                    <div className="mt-3 text-center">
                      <span className="text-[10px] font-mono text-emerald-400 animate-pulse font-medium">
                        ⌛ Starting Grid Launching in {room.countdown}s!
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Win history section */}
          <div className="border border-white/5 bg-[#0F1014]/60 backdrop-blur-xl rounded-2xl p-6 shadow-md mt-4">
            <h3 className="text-sm font-black font-mono tracking-wider uppercase text-[#D4AF37] mb-4 flex items-center gap-2">
              🏆 LATEST WINNER ACCLAMATIONS (ሽልማት አሸናፊዎች)
            </h3>
            <div className="overflow-x-auto min-h-[100px]">
              {winHistory.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 font-mono">No game sessions registered recently. Start the first match!</div>
              ) : (
                <table className="w-full border-collapse text-left font-mono text-xs text-slate-400">
                  <thead>
                    <tr className="border-b border-white/5 text-[10px] tracking-widest uppercase text-slate-500">
                      <th className="py-2.5 font-bold">Room Name</th>
                      <th className="py-2.5 font-bold">Winning Player</th>
                      <th className="py-2.5 font-bold">Lucky Draw Speed</th>
                      <th className="py-2.5 text-right font-bold">Credits Awarded</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {winHistory.map((item, idx) => (
                      <tr key={idx} className="hover:bg-white/2 transition-colors">
                        <td className="py-3 font-semibold text-slate-300">
                          {item.id === 'hist-1' ? 'Takashi Low Buy' : item.id === 'hist-2' ? 'Golden Sakura' : 'Tokyo Premium'}
                        </td>
                        <td className="py-3 flex items-center gap-1.5 text-white font-bold">
                          <Crown className="h-3. w-3 text-amber-500" />
                          {item.winnerName}
                        </td>
                        <td className="py-3">
                          {item.drawnCount} ball rolls
                        </td>
                        <td className="py-3 text-right font-black text-amber-400">
                          +{item.prizePool.toFixed(2)} ETB
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </main>
      )}

      {/* RENDER SCREEN 3: CARD STORE SELECTOR MENU (የካርቴላ ምርጫ) */}
      {currentScreen === 'CARD_STORE' && selectedRoom && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 relative z-10 flex flex-col gap-6" id="screen-card-store">
          
          {/* Header & Back Button */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-white/5 pb-4">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentScreen('LOBBY')}
                className="p-2 sm:p-3 hover:bg-[#16171D] border border-white/5 text-slate-300 hover:text-white rounded-xl transition-colors cursor-pointer"
                title="Back to Lobby"
                id="btn-store-back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div>
                <h2 className="text-xl sm:text-2xl font-black font-mono tracking-tight uppercase text-white">
                  Buy-in selection (የካርቴላ ምርጫ)
                </h2>
                <p className="text-xs text-slate-400 font-mono">
                  Room: <strong className="text-red-400">{selectedRoom.name}</strong> • Entry Fee: <strong>{selectedRoom.entryFee} ETB</strong>
                </p>
              </div>
            </div>

            <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-2.5 rounded-xl text-xs font-mono font-black tracking-wide">
              🚫 STRICT MATCH LIMIT: SELECT MAX 1 OR 2 CARTELLAS
            </div>
          </div>

          {/* Main Selection Area divided into Grid selection and beautiful Card preview */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            
            {/* Left Col: 50 Cartella visual grid */}
            <div className="bg-[#0F1014]/80 border border-white/5 rounded-2xl p-4 lg:col-span-7">
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-xs uppercase font-mono tracking-widest text-[#D4AF37] font-bold">
                  The 50 Cartella Racks (ቁጥር 1 - 50)
                </h3>
                <span className="text-xs font-mono text-slate-400">
                  Chosen: <strong className="text-red-400">{selectedCartellas.length}/2</strong> cards
                </span>
              </div>

              {/* Grid rack Container */}
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 max-h-[420px] overflow-y-auto pr-1">
                {Array.from({ length: 50 }, (_, i) => i + 1).map((idx) => {
                  const isSelected = selectedCartellas.includes(idx);
                  const isPreviewed = previewCartella === idx;

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        handleCartellaToggle(idx);
                        setPreviewCartella(idx);
                      }}
                      onMouseEnter={() => setPreviewCartella(idx)}
                      className={`h-12 w-full font-mono text-xs rounded-xl flex flex-col justify-center items-center relative transition-all border cursor-pointer ${
                        isSelected 
                          ? 'bg-gradient-to-b from-red-650 to-orange-650 border-red-500 text-white shadow-md font-bold scale-95' 
                          : isPreviewed 
                            ? 'bg-red-950/20 border-red-400/30 text-white font-bold'
                            : 'bg-[#15161C] border-white/5 text-slate-400 hover:border-white/10 hover:text-white'
                      }`}
                      id={`btn-cartella-rack-${idx}`}
                    >
                      {/* Selection order indicators */}
                      {isSelected && (
                        <div className="absolute top-0.5 right-0.5 p-0.5 bg-white text-black rounded-full leading-none">
                          <Check className="h-2 w-2 stroke-[4]" />
                        </div>
                      )}
                      
                      <span className="text-xs block">#{idx}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Col: High-End Live Preview of Selected/Hovered card */}
            <div className="bg-[#0F1014]/80 border border-white/5 rounded-2xl p-6 lg:col-span-5 flex flex-col items-center">
              <h3 className="text-xs uppercase font-mono tracking-widest text-slate-400 font-bold mb-4 w-full text-left">
                🔍 Cartella Layout Preview
              </h3>

              {previewCartella !== null ? (
                <div className="w-full flex flex-col items-center">
                  <div className="w-full max-w-[320px] border border-white/5 rounded-2xl bg-[#13141A] p-4 flex flex-col gap-3 relative shadow-2xl">
                    
                    {/* Header banner */}
                    <div className="flex justify-between items-center border-b border-white/5 pb-2">
                      <span className="text-sm font-bold font-mono text-[#D4AF37]">
                        CARTELLA #{previewCartella}
                      </span>
                      <span className="text-[9px] uppercase tracking-wider font-mono text-slate-500">
                        Stable Matrix Seed
                      </span>
                    </div>

                    {/* Miniature Grid Display */}
                    <div className="grid grid-cols-5 gap-1 font-mono text-xs text-center">
                      
                      {/* B - I - N - G - O label columns */}
                      {['B', 'I', 'N', 'G', 'O'].map((ch, id) => (
                        <div key={id} className="text-[10px] font-black text-slate-400 py-1 bg-[#1A1B22] rounded-md border border-white/5 select-none">
                          {ch}
                        </div>
                      ))}

                      {/* Display cells */}
                      {getPreMadeGrid(previewCartella).map((row, rIdx) => 
                        row.map((cell, cIdx) => (
                          <div 
                            key={`${rIdx}-${cIdx}`}
                            className={`aspect-square flex items-center justify-center rounded-lg border text-[11px] font-bold ${
                              cell === 'FREE' 
                                ? 'bg-gradient-to-r from-amber-500/10 to-orange-500/10 border-amber-500/30 text-amber-500 text-[10px]' 
                                : 'bg-[#15161C] border-white/5 text-slate-300'
                            }`}
                          >
                            {cell === 'FREE' ? '⭐' : cell}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="text-center mt-1">
                      {selectedCartellas.includes(previewCartella) ? (
                        <span className="text-[9px] text-[#D4AF37] uppercase tracking-wider font-semibold font-mono">
                          ★ SELECTED FOR GAMEPLAY TRANSIT
                        </span>
                      ) : (
                        <span className="text-[9px] text-slate-500 uppercase tracking-wider font-semibold font-mono">
                          ✦ Click to toggle buy-in selection
                        </span>
                      )}
                    </div>

                  </div>
                </div>
              ) : (
                <div className="h-[280px] w-full border border-dashed border-white/5 rounded-2xl flex flex-col items-center justify-center text-slate-500 font-mono text-xs">
                  Hover over cards to see layout grid matrix
                </div>
              )}
            </div>

          </div>

          {/* Floating Buy-In checkout Dock at bottom center */}
          <div className="sticky bottom-4 z-30 bg-[#0E0F14]/90 backdrop-blur-2xl border border-white/10 rounded-2xl p-5 shadow-2xl flex flex-col md:flex-row items-center justify-between gap-4 max-w-4xl w-full mx-auto self-center mt-3">
            <div className="text-center md:text-left font-mono">
              <span className="text-[10px] uppercase text-slate-500 font-bold block mb-0.5">Summary Selections</span>
              {selectedCartellas.length === 0 ? (
                <span className="text-red-400 text-sm font-semibold">Please select at least 1 card</span>
              ) : (
                <div className="flex gap-2 items-center flex-wrap">
                  <span className="text-white text-md font-extrabold">
                    {selectedCartellas.length} Cartella(s) (
                    {selectedCartellas.map(i => `#${i}`).join(', ')} )
                  </span>
                </div>
              )}
            </div>

            <div className="flex gap-3 shrink-0 items-center justify-end w-full md:w-auto">
              {/* Reset selections button */}
              {selectedCartellas.length > 0 && (
                <button
                  onClick={() => setSelectedCartellas([])}
                  className="px-4 py-3.5 bg-slate-900 border border-white/5 hover:border-red-500/20 text-slate-400 hover:text-white rounded-xl text-xs font-mono cursor-pointer transition-colors"
                >
                  Clear Selection
                </button>
              )}

              {/* Enter game room button */}
              <button
                onClick={handleConfirmCartellasEnter}
                disabled={selectedCartellas.length === 0}
                className="flex-1 md:flex-none cursor-pointer bg-gradient-to-r from-red-600 via-orange-600 to-amber-600 hover:brightness-110 active:scale-[0.98] transition-all text-white font-mono uppercase text-xs tracking-widest font-black py-4 px-8 rounded-xl disabled:from-slate-800 disabled:to-slate-900 disabled:text-slate-500 disabled:cursor-not-allowed shadow-xl shadow-red-500/10 flex items-center justify-center gap-1.5"
                id="btn-store-lock-and-join"
              >
                Lock Selection & Buy-In ({selectedRoom.entryFee} ETB)
              </button>
            </div>
          </div>

        </main>
      )}

      {/* RENDER SCREEN 4: HIGH-END LIVE GAME ARENA */}
      {currentScreen === 'GAME' && currentRoom && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 relative z-10 flex flex-col gap-6" id="screen-game-playing">
          
          {/* Header Bar Arena Dashboard */}
          <div className="flex flex-col md:flex-row items-center justify-between gap-4 border-b border-white/5 pb-4">
            
            {/* Title & Back Link */}
            <div className="flex items-center gap-3 self-start md:self-auto">
              <button
                onClick={handleLeaveGame}
                className="p-2 sm:p-3 hover:bg-[#16171D] border border-white/5 text-slate-300 hover:text-white rounded-xl transition-all cursor-pointer"
                title="Leave match table"
                id="btn-game-leave"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div>
                <span className="block text-[8px] uppercase tracking-widest text-[#D4AF37] font-mono font-bold">
                  ★ ACTIVE CASINO ARENA
                </span>
                <h2 className="text-lg sm:text-xl font-black font-mono text-white tracking-tight uppercase leading-none">
                  {currentRoom.name}
                </h2>
              </div>
            </div>

            {/* Glowing gold centered prize pool display */}
            <div className="bg-[#13141C]/80 border-2 border-amber-500/20 py-2.5 px-6 rounded-2xl text-center shadow-[0_0_25px_rgba(245,158,11,0.15)] select-none">
              <span className="block text-[9px] uppercase tracking-widest text-slate-400 font-mono font-black mb-0.5">
                🏆 DYNAMIC COFFER PRIZE POOL
              </span>
              <span className="text-2xl sm:text-3xl font-black text-amber-400 tracking-wider font-mono shadow-text">
                {currentRoom.prizePool.toFixed(2)} <span className="text-lg text-[#D4AF37] uppercase">ETB</span>
              </span>
            </div>

            {/* Connection and sound panel */}
            <div className="flex items-center gap-3 justify-end self-end md:self-auto font-mono text-xs">
              
              {/* Speaker indicators */}
              <button
                onClick={() => setSoundEnabled(!soundEnabled)}
                className={`py-2 px-3 rounded-xl border flex items-center gap-1.5 cursor-pointer transition-all ${
                  soundEnabled 
                    ? 'border-emerald-500/30 text-emerald-400 bg-emerald-950/20' 
                    : 'border-red-500/30 text-red-500 bg-red-950/20'
                }`}
                id="btn-game-ambient-audio"
              >
                {soundEnabled ? (
                  <>
                    <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                    <span>audio ON</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    <span>Mute</span>
                  </>
                )}
              </button>

              <span className="p-2 border border-white/5 rounded-xl bg-slate-900/45 text-slate-400">
                Draw loop: 3s
              </span>
            </div>

          </div>

          {/* Lobby preparation / Waiting state */}
          {currentRoom.state === 'LOBBY' && (
            <div className="flex-1 bg-[#0F1014]/60 backdrop-blur-2xl border border-white/5 rounded-3xl p-8 flex flex-col items-center justify-center text-center max-w-2xl w-full mx-auto my-12 relative overflow-hidden shadow-2xl">
              <div className="absolute top-0 inset-x-0 h-[2px] bg-amber-500 animate-pulse"></div>
              
              <div className="relative mb-6">
                <div className="absolute h-24 w-24 bg-amber-500/10 rounded-full animate-ping"></div>
                <div className="h-20 w-20 bg-[#16171D] border-2 border-amber-500/40 rounded-full flex items-center justify-center text-3xl shadow-xl">
                  ⌛
                </div>
              </div>

              <h3 className="text-xl font-black font-mono text-white mb-2 uppercase">
                Waiting for Arena Competitors
              </h3>
              
              <div className="text-xs sm:text-sm text-slate-300 font-mono space-y-1 mb-6">
                <p>Grid buy-in verified. Entry fee is locked in the smart coffer.</p>
                <div className="inline-block py-1 px-4 bg-slate-900 rounded-full border border-white/5 mt-2 text-[#D4AF37]">
                  Players in room: <strong>{currentRoom.players.length}/12</strong>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 w-full max-w-md">
                {/* Instant force draw start lobby for reviewers/testers */}
                <button
                  onClick={handleInstantStartBypass}
                  className="flex-1 cursor-pointer bg-gradient-to-r from-red-600 to-orange-650 hover:brightness-110 active:scale-95 transition-all text-white font-mono uppercase text-[10px] tracking-widest font-black py-4 px-6 rounded-2xl shadow-lg border border-red-500/20"
                  id="btn-bypass-start-now"
                >
                  ⚡ Start Immediately (Test Bypass)
                </button>
              </div>

              <div className="mt-8 pt-4 border-t border-white/5 w-full text-[10px] text-slate-500 uppercase tracking-widest font-mono">
                Game starts automatically as soon as 2 real competitors join.
              </div>
            </div>
          )}

          {/* PLAYING STATE: Split view of 75-Ball Tracking matrix and chosen grid cards */}
          {currentRoom.state === 'PLAYING' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              
              {/* Left Column: The 75-Ball Master Grid Tracking */}
              <div className="bg-[#0F1014]/60 backdrop-blur-2xl border border-white/5 rounded-3xl p-5 lg:col-span-4 flex flex-col">
                <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-4">
                  <h3 className="text-xs uppercase font-mono tracking-widest font-black text-slate-300">
                    🎱 TRACKING INTERFACE (የተጠሩ ቁጥሮች)
                  </h3>
                  <span className="text-[10px] uppercase font-mono text-[#D4AF37] tracking-wider animate-pulse">
                     Sequence rolling live
                  </span>
                </div>

                {/* 75 Grid divided by B I N G O boundaries */}
                <div className="flex flex-col gap-3">
                  {['B', 'I', 'N', 'G', 'O'].map((letter, colIdx) => {
                    const startNum = colIdx * 15 + 1;
                    const letterNums = Array.from({ length: 15 }, (_, i) => startNum + i);

                    return (
                      <div key={letter} className="flex gap-2 items-center">
                        {/* Letter Header */}
                        <div className="h-8 w-8 rounded-xl bg-gradient-to-b from-slate-900 to-[#16171D] border border-white/5 flex items-center justify-center font-mono font-black text-xs text-[#D4AF37] select-none shrink-0">
                          {letter}
                        </div>

                        {/* Numbers inside letter row */}
                        <div className="flex-1 grid grid-cols-5 sm:grid-cols-15 gap-1">
                          {letterNums.map((num) => {
                            const isDrawn = currentRoom.drawnNumbers.includes(num);

                            return (
                              <div
                                key={num}
                                className={`h-6 rounded-md flex items-center justify-center text-[10px] font-mono font-bold transition-all ${
                                  isDrawn 
                                    ? 'bg-gradient-to-r from-amber-500 to-yellow-500 text-black shadow-[0_0_12px_rgba(245,158,11,0.4)] scale-105 font-black border border-amber-300' 
                                    : 'bg-[#14151C]/60 text-slate-500 border border-white/2 hover:text-slate-300'
                                }`}
                                title={isDrawn ? 'Drawn!' : 'Remaining'}
                              >
                                {num}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Drawn sequence footer status */}
                <div className="mt-5 border-t border-white/5 pt-4 text-center">
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-widest block mb-2">Last Drawn Ball</span>
                  {currentRoom.luckyNumber ? (
                    <div className="inline-flex items-center gap-2">
                      <div className="h-10 w-10 rounded-full bg-gradient-to-r from-amber-500 via-orange-500 to-red-500 text-black font-mono font-black text-md flex items-center justify-center shadow-lg shadow-amber-500/20 scale-110">
                        {currentRoom.luckyNumber}
                      </div>
                      <span className="text-xs font-mono font-black text-amber-400 capitalize bg-amber-500/10 py-1 px-3 border border-amber-500/20 rounded-md">
                        {numberToAmharicWord(currentRoom.luckyNumber)}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500 font-mono">No balls drawn yet. Rolling shortly...</span>
                  )}
                </div>

              </div>

              {/* Right Column: Dynamic Playable Dual Matrix Cards */}
              <div className="lg:col-span-8 flex flex-col gap-6">

                {/* Subtitle status instructions */}
                <div className="flex items-center justify-between bg-gradient-to-r from-[#17181F]/40 to-transparent p-3 border border-white/5 rounded-xl">
                  <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />
                    Match numbers calling in the broadcaster. Stamp cells with simple clicks!
                  </span>
                  
                  <span className="text-[10px] font-mono text-slate-400">
                    Total drawn sequence: <strong>{currentRoom.drawnNumbers.length}</strong> rolls
                  </span>
                </div>

                {/* Cards Container: side-by-side on large viewport */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                  
                  {/* Card 1 */}
                  {playerCard && (
                    <div className="bg-[#0F1014]/65 border border-white/5 rounded-3xl p-5 flex flex-col gap-3 relative shadow-2xl overflow-hidden">
                      {/* Decorative layout border glow */}
                      <div className="absolute top-0 inset-x-0 h-[3px] bg-red-650"></div>

                      <div className="flex justify-between items-center border-b border-white/5 pb-2">
                        <span className="text-xs font-black font-mono tracking-widest text-[#D4AF37]">
                          ★ CARTELLA #{playerCard.cardIndex || 1}
                        </span>
                        
                        <span className="text-[9px] uppercase tracking-wider font-mono text-slate-500">
                          Active Grid Card 1
                        </span>
                      </div>

                      {/* Card Layout matrix */}
                      <div className="grid grid-cols-5 gap-1.5 font-mono text-sm text-center">
                        {/* Headers */}
                        {['B', 'I', 'N', 'G', 'O'].map((ch) => (
                          <div key={ch} className="text-xs font-black text-slate-400 py-1.5 bg-[#1B1D25] rounded-xl border border-white/5 select-none">
                            {ch}
                          </div>
                        ))}

                        {/* Cells */}
                        {playerCard.grid.map((row, rIdx) => 
                          row.map((cell, cIdx) => {
                            const isMarked = localMarked1[rIdx]?.[cIdx] || cell === 'FREE';
                            const matchesDrawn = cell === 'FREE' || currentRoom.drawnNumbers.includes(cell);

                            return (
                              <button
                                key={`${rIdx}-${cIdx}`}
                                type="button"
                                onClick={() => handleCellClickAndMark(1, rIdx, cIdx)}
                                className={`aspect-square rounded-xl flex flex-col justify-center items-center border font-bold relative transition-all cursor-pointer ${
                                  cell === 'FREE'
                                    ? 'bg-gradient-to-r from-amber-500/10 to-orange-500/10 border-amber-500/40 text-amber-500 text-xs'
                                    : isMarked
                                      ? 'bg-gradient-to-b from-red-650 via-orange-650 to-amber-600 border-red-500 text-white shadow-lg animate-pulse font-black scale-95'
                                      : matchesDrawn
                                        ? 'bg-[#1F1916] border-amber-500/30 text-amber-400 hover:border-amber-500/50'
                                        : 'bg-[#14151C] border-white/5 text-slate-300 hover:border-white/10 hover:text-white'
                                }`}
                                id={`btn-grid1-cell-${rIdx}-${cIdx}`}
                              >
                                {cell === 'FREE' ? (
                                  <>
                                    <span className="text-lg">⭐</span>
                                    <span className="text-[7px] uppercase block tracking-tighter text-amber-500">FREE</span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-md">{cell}</span>
                                    {/* Small indicator match point helper */}
                                    {matchesDrawn && !isMarked && (
                                      <span className="absolute bottom-1 h-1.5 w-1.5 bg-[#D4AF37] rounded-full animate-ping"></span>
                                    )}
                                  </>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* Card 2 (If chosen by player) */}
                  {playerCard && playerCard.grid2 && (
                    <div className="bg-[#0F1014]/65 border border-white/5 rounded-3xl p-5 flex flex-col gap-3 relative shadow-2xl overflow-hidden">
                      <div className="absolute top-0 inset-x-0 h-[3px] bg-amber-500"></div>

                      <div className="flex justify-between items-center border-b border-white/5 pb-2">
                        <span className="text-xs font-black font-mono tracking-widest text-[#D4AF37]">
                          ★ CARTELLA #{playerCard.cardIndex2 || 2}
                        </span>
                        
                        <span className="text-[9px] uppercase tracking-wider font-mono text-slate-500">
                          Active Grid Card 2
                        </span>
                      </div>

                      {/* Card Layout matrix */}
                      <div className="grid grid-cols-5 gap-1.5 font-mono text-sm text-center">
                        {/* Headers */}
                        {['B', 'I', 'N', 'G', 'O'].map((ch) => (
                          <div key={ch} className="text-xs font-black text-slate-400 py-1.5 bg-[#1B1D25] rounded-xl border border-white/5 select-none">
                            {ch}
                          </div>
                        ))}

                        {/* Cells */}
                        {playerCard.grid2.map((row, rIdx) => 
                          row.map((cell, cIdx) => {
                            const isMarked = localMarked2[rIdx]?.[cIdx] || cell === 'FREE';
                            const matchesDrawn = cell === 'FREE' || currentRoom.drawnNumbers.includes(cell);

                            return (
                              <button
                                key={`${rIdx}-${cIdx}`}
                                type="button"
                                onClick={() => handleCellClickAndMark(2, rIdx, cIdx)}
                                className={`aspect-square rounded-xl flex flex-col justify-center items-center border font-bold relative transition-all cursor-pointer ${
                                  cell === 'FREE'
                                    ? 'bg-gradient-to-r from-amber-500/10 to-orange-500/10 border-amber-500/40 text-amber-500 text-xs'
                                    : isMarked
                                      ? 'bg-gradient-to-b from-amber-550 via-orange-650 to-red-600 border-amber-500 text-white shadow-lg animate-pulse font-black scale-95'
                                      : matchesDrawn
                                        ? 'bg-[#1F1916] border-amber-500/30 text-amber-400 hover:border-amber-500/50'
                                        : 'bg-[#14151C] border-white/5 text-slate-300 hover:border-white/10 hover:text-white'
                                }`}
                                id={`btn-grid2-cell-${rIdx}-${cIdx}`}
                              >
                                {cell === 'FREE' ? (
                                  <>
                                    <span className="text-lg">⭐</span>
                                    <span className="text-[7px] uppercase block tracking-tighter text-amber-500">FREE</span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-md">{cell}</span>
                                    {/* Small indicator match point helper */}
                                    {matchesDrawn && !isMarked && (
                                      <span className="absolute bottom-1 h-1.5 w-1.5 bg-[#D4AF37] rounded-full animate-ping"></span>
                                    )}
                                  </>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* Render single card filler warning to balance view */}
                  {playerCard && !playerCard.grid2 && (
                    <div className="h-full min-h-[310px] bg-gradient-to-b from-[#14151C]/15 to-transparent border border-dashed border-white/5 rounded-3xl flex flex-col items-center justify-center p-6 text-center text-slate-500 font-mono">
                      <span className="text-sm font-semibold mb-1">Standard 1-Card View Active</span>
                      <p className="text-[10px] leading-relaxed max-w-[220px]">
                        You can purchase up to 2 distinct cards per session inside the Lobby room card store.
                      </p>
                    </div>
                  )}

                </div>

                {/* Dynamic claim control header bar action */}
                <div className="flex gap-4 items-center">
                  <button
                    onClick={handleClaimBingo}
                    className={`flex-1 cursor-pointer font-mono tracking-widest uppercase text-base font-black py-4 px-6 rounded-2xl shadow-xl flex items-center justify-center gap-2.5 transition-all outline-none ${
                      winStatus.won 
                        ? 'bg-gradient-to-r from-amber-500 via-orange-600 to-red-650 text-white animate-bounce shadow-[0_0_25px_rgba(245,158,11,0.5)] border-2 border-yellow-300/40' 
                        : 'bg-gradient-to-r from-red-600 to-orange-600 disabled:from-slate-800 disabled:to-slate-900 disabled:text-slate-500 text-white shadow-lg'
                    }`}
                    id="btn-claim-bingo"
                  >
                    <Crown className="h-5 w-5 text-yellow-300 shrink-0 stroke-[3]" />
                    {winStatus.won ? `CLAIM BINGO NOW! (${winStatus.type})` : 'Claim BINGO!'}
                  </button>
                </div>

              </div>

            </div>
          )}

          {/* FINISHED STATE OVERLAY RESULTS */}
          {currentRoom.state === 'FINISHED' && (
            <div className="fixed inset-0 z-50 bg-[#070709]/95 backdrop-blur-md flex flex-col justify-center items-center p-4">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="max-w-md w-full bg-[#0F1014] border border-white/10 rounded-3xl p-8 text-center shadow-2xl relative"
              >
                {/* Ambient glow container */}
                <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-[#D4AF37] to-amber-500"></div>

                <div className="text-5xl mb-4 text-center select-none">👑</div>

                <h3 className="text-2xl font-black font-mono tracking-tight text-[#D4AF37] uppercase mb-1">
                  Arena Round Complete
                </h3>
                <p className="text-xs uppercase font-mono tracking-widest text-slate-500 mb-6">
                  የጨዋታው ውጤት መግለጫ (Final standings)
                </p>

                {/* winner showcase detail */}
                <div className="bg-[#171822] rounded-2xl p-5 border border-white/5 font-mono mb-6 text-center">
                  <span className="block text-[10px] uppercase text-slate-400 font-medium mb-1">Champion Winner</span>
                  <span className="text-lg font-black text-white flex items-center justify-center gap-1.5">
                    <Crown className="h-4 w-4 text-amber-500" />
                    {currentRoom.winnerName || 'Unknown Tokyo Player'}
                  </span>
                  
                  <span className="block text-xs font-bold text-amber-400 mt-2">
                    Credits Won: {currentRoom.winnerId === userId ? `+${currentRoom.prizePool.toFixed(2)}` : `${currentRoom.prizePool.toFixed(2)}`} ETB
                  </span>
                </div>

                <div className="flex flex-col gap-2 font-mono">
                  {currentRoom.winnerId === userId ? (
                    <div className="py-2.5 px-4 bg-emerald-950/20 border border-emerald-550/20 text-emerald-400 text-xs rounded-xl mb-4">
                      🎉 Congratulations! Wealth points credited directly in your wallet coffer.
                    </div>
                  ) : (
                    <div className="py-2.5 px-4 bg-red-950/20 border border-red-550/20 text-slate-400 text-xs rounded-xl mb-4">
                      Better luck on the next table queue! Select another room Cartella and jump right back in!
                    </div>
                  )}

                  <button
                    onClick={handleLeaveGame}
                    className="w-full cursor-pointer py-4 bg-gradient-to-r from-red-650 to-orange-650 hover:brightness-110 text-white text-xs font-black tracking-widest uppercase rounded-xl transition-all"
                    id="btn-round-close-back"
                  >
                    Back to Arena Lobby Code
                  </button>
                </div>

              </motion.div>
            </div>
          )}

        </main>
      )}

      {/* COMPACT LEDGER SIDE-DRAWER PANEL FOR WALLET TRANSACTIONS */}
      <AnimatePresence>
        {showWalletDrawer && (
          <div className="fixed inset-0 z-50 flex justify-end">
            
            {/* Backdrop click leaves */}
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setShowWalletDrawer(false);
                setTxMessage(null);
              }}
              className="absolute inset-0 bg-[#000000]/65 backdrop-blur-xs cursor-pointer"
            ></motion.div>

            {/* Slide block */}
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 20, stiffness: 200 }}
              className="relative w-full max-w-md bg-[#0F1014] border-l border-white/10 p-6 flex flex-col justify-between overflow-y-auto"
            >
              <div>
                
                {/* Header title */}
                <div className="flex justify-between items-center border-b border-white/5 pb-4 mb-6">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-5 w-5 text-[#D4AF37]" />
                    <h3 className="text-md uppercase font-mono tracking-wider text-white font-extrabold">
                      Casino Wallet Ledger (ሒሳብ ገቢና ወጪ)
                    </h3>
                  </div>
                  <button 
                    onClick={() => {
                      setShowWalletDrawer(false);
                      setTxMessage(null);
                    }}
                    className="p-1 px-2 hover:bg-[#16171F] border border-white/5 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Payout balance details */}
                <div className="bg-[#17181F] rounded-2xl p-5 border border-white/5 font-mono mb-6 relative">
                  <span className="block text-[8px] uppercase tracking-wider text-slate-500 font-bold mb-1">Available Play Funds</span>
                  <div className="text-3xl font-black text-[#D4AF37]">
                    {userProfile ? userProfile.balance.toFixed(2) : '100.00'} <span className="text-sm">ETB</span>
                  </div>
                  <span className="block text-[9px] text-slate-500 mt-2">
                    Username: {username || 'GUEST'}
                  </span>
                </div>

                {themeNotificationMessage(txMessage)}

                {/* Subheading Tab Panel links */}
                <div className="space-y-6">
                  
                  {/* Option 1: Fast Deposit Chapa simulator initiation */}
                  <div className="border border-white/5 rounded-2xl bg-slate-900/40 p-4">
                    <span className="block text-[10px] uppercase font-mono tracking-widest text-slate-400 mb-3 font-semibold">
                      📥 Quick Deposit (ገንዘብ አስገባ)
                    </span>
                    
                    <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                      <button
                        type="button"
                        onClick={() => { setPaymentMethod('CHAPA_SIMULATOR'); setTxMessage(null); }}
                        className={`p-2 rounded-lg border font-bold text-center transition-all cursor-pointer ${
                          paymentMethod === 'CHAPA_SIMULATOR' 
                            ? 'bg-gradient-to-r from-red-650 to-orange-650 border-[#D4AF37] text-white' 
                            : 'bg-[#15161D] border-white/5 text-slate-400'
                        }`}
                      >
                        Sim Code
                      </button>
                      <button
                        type="button"
                        onClick={() => { setPaymentMethod('CHAPA_LIVE'); setTxMessage(null); }}
                        className={`p-2 rounded-lg border font-bold text-center transition-all cursor-pointer ${
                          paymentMethod === 'CHAPA_LIVE' 
                            ? 'bg-gradient-to-r from-red-650 to-orange-650 border-[#D4AF37] text-white' 
                            : 'bg-[#15161D] border-white/5 text-slate-400'
                        }`}
                      >
                        Live Chapa
                      </button>
                      <button
                        type="button"
                        onClick={() => { setPaymentMethod('TELEBIRR_MANUAL'); setTxMessage(null); }}
                        className={`p-2 rounded-lg border font-bold text-center transition-all cursor-pointer ${
                          paymentMethod === 'TELEBIRR_MANUAL' 
                            ? 'bg-gradient-to-r from-red-650 to-orange-650 border-[#D4AF37] text-white' 
                            : 'bg-[#15161D] border-white/5 text-slate-400'
                        }`}
                      >
                        Telebirr
                      </button>
                    </div>

                    {paymentMethod !== 'TELEBIRR_MANUAL' ? (
                      <form onSubmit={handleDepositInitiate} className="space-y-4 mt-4">
                        <div className="flex gap-2">
                          <input
                            type="number"
                            value={depositAmount}
                            onChange={(e) => setDepositAmount(e.target.value)}
                            placeholder="Amount in ETB"
                            className="flex-1 bg-[#16171D] border border-white/5 rounded-xl py-3 px-4 text-white font-mono text-xs focus:ring-1 focus:ring-red-500/20 text-center"
                          />
                          <button
                            type="submit"
                            disabled={payoutLoading}
                            className="cursor-pointer bg-gradient-to-r from-red-600 to-orange-600 hover:brightness-110 active:scale-95 text-white font-mono uppercase text-[10px] tracking-wider font-extrabold px-5 rounded-xl shadow-lg transition-all"
                          >
                            {payoutLoading ? 'Executing...' : 'Deposit'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={handleTelebirrManualSubmit} className="space-y-4 mt-4">
                        
                        {/* Premium Instructions */}
                        <div className="bg-[#171822] border border-[#D4AF37]/25 rounded-xl p-3.5 space-y-3 font-mono text-xs text-slate-300">
                          <p className="leading-relaxed text-slate-200">
                            በቴሌብር (Telebirr) ወደ ስልክ ቁጥር <strong className="text-[#D4AF37] text-sm">0922958613</strong> ብር ያስገቡ።
                          </p>
                          
                          <div className="flex items-center justify-between gap-2.5 bg-[#0F1014] rounded-lg p-2 border border-white/5">
                            <span className="text-white text-xs select-all">0922958613</span>
                            <button
                              type="button"
                              onClick={handleCopyNumber}
                              className="px-3 py-1.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:brightness-110 text-white rounded-md text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none transition-all"
                            >
                              {copiedPhone ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-yellow-300 stroke-[3]" />
                                  Copied!
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5 stroke-[2.5]" />
                                  Copy Number
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Text area for pasting SMS */}
                        <div className="space-y-1">
                          <label className="block text-[8px] uppercase tracking-wider text-slate-500 font-bold font-mono">
                            Paste Telebirr Confirmation SMS (የቴሌብር SMS ጽሑፍ ያስገቡ)
                          </label>
                          <textarea
                            rows={3}
                            value={telebirrSMS}
                            onChange={(e) => setTelebirrSMS(e.target.value)}
                            placeholder="የቴሌብር ማረጋገጫ SMS ሙሉውን እዚህ ይለጥፉ..."
                            className="w-full bg-[#16171D] border border-white/5 rounded-xl p-3 text-slate-200 font-mono text-xs focus:ring-1 focus:ring-red-500/20 placeholder:text-slate-600 block"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={payoutLoading}
                          className="w-full cursor-pointer bg-gradient-to-r from-[#D4AF37] via-amber-600 to-orange-600 hover:brightness-110 active:scale-95 text-white font-mono uppercase text-[10px] tracking-wider py-3.5 rounded-xl shadow-xl font-black transition-all flex items-center justify-center gap-2"
                        >
                          <Sparkles className="h-4 w-4 text-yellow-200 animate-pulse" />
                          {payoutLoading ? 'ማረጋገጫ ላይ ነው...' : 'Verify SMS & Deposit'}
                        </button>

                      </form>
                    )}
                  </div>

                  {/* Option 2: Withdrawals management */}
                  <div className="border border-white/5 rounded-2xl bg-slate-900/40 p-4">
                    <span className="block text-[10px] uppercase font-mono tracking-widest text-slate-400 mb-3 font-semibold">
                      📤 Withdraw Wealth (ብድር ወጪ ማድረጊያ)
                    </span>
                    <form onSubmit={handleWithdrawalRequest} className="space-y-3 font-mono text-xs">
                      
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[8px] uppercase text-slate-500 font-bold mb-1">payout system</label>
                          <select
                            value={withdrawBank}
                            onChange={(e) => setWithdrawBank(e.target.value)}
                            className="w-full bg-[#16171D] border border-white/5 rounded-xl py-2 px-3 text-slate-200"
                          >
                            <option value="Telebirr">Telebirr</option>
                            <option value="CBE Birr">CBE Birr</option>
                            <option value="Awash Bank">Awash Bank</option>
                            <option value="Suica Card">Suica Card</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[8px] uppercase text-slate-500 font-bold mb-1">Amount to send</label>
                          <input
                            type="number"
                            value={withdrawAmount}
                            onChange={(e) => setWithdrawAmount(e.target.value)}
                            placeholder="Min 50"
                            className="w-full bg-[#16171D] border border-white/5 rounded-xl py-2 px-3 text-white"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[8px] uppercase text-slate-500 font-bold mb-1">recipient phone / acc no.</label>
                        <input
                          type="text"
                          value={withdrawAccNo}
                          onChange={(e) => setWithdrawAccNo(e.target.value)}
                          placeholder="e.g. 0912345678"
                          className="w-full bg-[#16171D] border border-white/5 rounded-xl py-2 px-3 text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[8px] uppercase text-slate-500 font-bold mb-1">Full recipient Name</label>
                        <input
                          type="text"
                          value={withdrawAccHolder}
                          onChange={(e) => setWithdrawAccHolder(e.target.value)}
                          placeholder="Account Holder Name"
                          className="w-full bg-[#16171D] border border-white/5 rounded-xl py-2 px-3 text-white"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={payoutLoading}
                        className="w-full mt-2 cursor-pointer bg-gradient-to-r from-red-600 via-orange-600 to-amber-600 hover:brightness-110 active:scale-95 text-white font-mono uppercase text-[10px] tracking-wider py-3 px-4 rounded-xl shadow-lg font-black transition-all"
                        id="btn-withdraw-submit"
                      >
                        {payoutLoading ? 'Validating request...' : 'Submit Withdrawal Request'}
                      </button>

                    </form>
                  </div>

                </div>

              </div>

              {/* Static Simulator action when redirect yields parameter matching */}
              {simulatorInfo && (
                <div className="bg-amber-500/10 border-2 border-dashed border-amber-500/30 p-4 rounded-2xl font-mono text-center">
                  <span className="block text-[10px] text-amber-500 uppercase font-black tracking-widest mb-2 animate-bounce">
                    🏮 ET CHAPAS MOCK WEBHOOK GATEWAY 🏮
                  </span>
                  <p className="text-[10px] text-slate-400 leading-relaxed mb-3">
                    Ref: <strong>{simulatorInfo.txRef}</strong> • Payout: <strong>{simulatorInfo.amount} ETB</strong>
                  </p>
                  
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleSimulatorApproval('SUCCESS')}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer"
                    >
                      Approve Simulation
                    </button>
                    <button
                      onClick={() => handleSimulatorApproval('CANCEL')}
                      className="py-2 px-3 rounded-xl bg-red-950/20 border border-red-500/30 text-red-400 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="text-center text-[10px] text-slate-600 uppercase tracking-widest font-mono pt-4 border-t border-white/5">
                Processed via secure Tokyo server infrastructure.
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* COMPACT MODAL FOR RULES & HOW TO PLAY */}
      <AnimatePresence>
        {showHowToPlay && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowHowToPlay(false)}
              className="absolute inset-0 bg-black/75 backdrop-blur-sm cursor-pointer"
            ></motion.div>

            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-xl bg-[#0F1014] border border-white/10 rounded-3xl p-6 shadow-2xl z-10"
            >
              <div className="flex justify-between items-center border-b border-white/5 pb-3 mb-4 font-mono">
                <h3 className="text-md uppercase tracking-wider text-white font-black">
                  የፖከር ቢንጎ አጨዋወት ደንብ (Rules Guide)
                </h3>
                <button 
                  onClick={() => setShowHowToPlay(false)}
                  className="p-1 px-2 hover:bg-[#16171F] border border-white/5 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4 text-xs sm:text-sm text-slate-300 font-mono leading-relaxed max-h-[380px] overflow-y-auto pr-1">
                <p className="border-l-2 border-red-500 pl-3">
                  <strong>የካርቴላ ምርጫ (The 50 Cartella Limit):</strong> ከመጫወትዎ በፊት ከ1 እስከ 50 ካርቴላዎች ውስጥ የሚፈልጉትን ከ1 እስከ 2 ካርቴላዎች መርጠው ማስገባት ይችላሉ። ከ2 በላይ ካርቴላ በአንድ ግዜ መያዝ በጥብቅ የተከለከለ ነው።
                </p>
                <div className="bg-[#17181F] rounded-xl p-3 border border-white/5">
                  <span className="block text-[10px] font-black uppercase text-[#D4AF37] mb-1">Eligible Winning Patterns:</span>
                  <ul className="list-disc pl-5 space-y-1 text-xs">
                    <li><strong>Rows (አግድም):</strong> Any of the 5 horizontal lines matched fully.</li>
                    <li><strong>Columns (ቁልቁል):</strong> Any of the 5 vertical lines matched fully.</li>
                    <li><strong>Diagonals (ዲያጎናል):</strong> Standard diagonal configurations.</li>
                    <li><strong>Two Diagonal Corners Pattern:</strong> All 4 outer corners are marked.</li>
                  </ul>
                </div>
                <p>
                  <strong>ድምፅ ማስተካከያ (Announcer):</strong> በጨዋታ ላይ እያሉ የሚጠሩት ቁጥሮች በአማርኛ ቋንቋ እንዲጠሩ ዌብሳይቱ ላይ የተዘጋጀውን ድምፅ መጠቀም ይችላሉ። ከፈለጉም ድምጹን ማጥፋት (Mute) ይችላሉ።
                </p>
              </div>

              <button
                onClick={() => setShowHowToPlay(false)}
                className="w-full mt-6 py-3.5 bg-slate-900 border border-white/5 hover:bg-slate-800 text-white rounded-xl text-xs uppercase font-mono font-black tracking-widest cursor-pointer transition-colors"
              >
                እሺ ገብቶኛል (Acknowledge)
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Dynamic persistent bottom ticker */}
      <footer className="py-4 border-t border-white/5 bg-[#070709]/60 font-mono mt-auto relative z-10 text-center select-none text-[9px] uppercase tracking-wider text-slate-600">
        🎮 Tokyo Bingo System © 2026. Real-time draw verification synced over standard security websockets.
      </footer>

    </div>
  );
}

// Financial message block styling helper
function themeNotificationMessage(message: { type: 'success' | 'fail'; text: string } | null) {
  if (!message) return null;
  return (
    <div className={`p-4 rounded-xl border text-xs leading-relaxed font-mono mb-6 flex items-start gap-2 ${
      message.type === 'success'
        ? 'bg-emerald-950/20 border-emerald-500/20 text-emerald-400'
        : 'bg-red-950/20 border-red-500/20 text-red-300'
    }`}>
      {message.type === 'success' ? (
        <CheckCircle className="h-4.5 w-4.5 text-emerald-400 shrink-0" />
      ) : (
        <AlertCircle className="h-4.5 w-4.5 text-red-400 shrink-0" />
      )}
      <span>{message.text}</span>
    </div>
  );
}
