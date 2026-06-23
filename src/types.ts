export interface User {
  id: string;
  username: string;
  email: string;
  balance: number; // in ETB
}

export interface GameRoom {
  id: string;
  name: string;
  entryFee: number; // 20, 50, or 100 ETB
  state: 'LOBBY' | 'PLAYING' | 'FINISHED';
  players: string[]; // User IDs
  drawnNumbers: number[];
  luckyNumber?: number; // Last called number
  prizePool: number; // entryFee * players.length * 0.85
  winnerId?: string;
  winnerName?: string;
  countdown: number; // Seconds until start or next card
  nextDrawIn: number; // Seconds until next number (e.g. 5s loop)
}

export type BingoGrid = (number | 'FREE')[][];

export interface BingoCard {
  userId: string;
  roomId: string;
  grid: BingoGrid;
  markedGrid: boolean[][]; // 5x5 tracking matches
}

export interface Deposit {
  id: string;
  userId: string;
  amount: number;
  txRef: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'completed' | 'COMPLETED';
  paymentMethod: 'CHAPA_LIVE' | 'CHAPA_SIMULATOR';
  createdAt: string;
}

export interface Withdrawal {
  id: string;
  userId: string;
  amount: number;
  bankName: string; // e.g., Telebirr, CBE, Awash
  accountNumber: string;
  accountHolderName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}

export interface GameHistoryEntry {
  id: string;
  roomId: string;
  entryFee: number;
  prizePool: number;
  winnerName: string;
  drawnCount: number;
  createdAt: string;
}

export interface ServerState {
  users: Record<string, User>;
  rooms: Record<string, GameRoom>;
  cards: Record<string, Record<string, BingoCard>>; // roomId -> userId -> Card
  deposits: Deposit[];
  withdrawals: Withdrawal[];
  history: GameHistoryEntry[];
  verifiedTelebirrTxIds?: string[];
}
