export type CategoryType = 'newbie_1v1' | 'pro_2v2';
// A knockout bracket: one per category, plus (Jungle) the 2vs2 bracket of teams drawn across both categories.
export type BracketId = CategoryType | 'mixed_2v2';

export type ActiveViewType =
  | 'prelim'
  | 'prelim_results'
  | 'prelim_guest'
  | 'prelim_screen'
  | 'prelim_screen_led'
  | 'bracket_guest'
  | 'bracket_screen'
  | 'match_guest'
  | 'teams'
  | 'bracket'
  | 'battle'
  | 'stage'
  | 'judge'
  | 'mc'
  | 'dancers'
  | 'sheets'
  | 'storage'
  | 'stage_control'
  | 'checkin'
  | 'judge_accounts'
  | 'staff_accounts'
  | 'rehearsal'
  | 'event_settings';

// What the LED screen shows; written by admins at /admin/led, read by /led.
export type StageSceneType = 'idle' | 'battle' | 'prelim_leaderboard' | 'bracket';

export interface StageVideo {
  name: string;
  url: string;
}

export interface StageState {
  id: string; // screenId
  scene: StageSceneType;
  category: BracketId; // category for the prelim leaderboard, bracket for the knockout bracket scene
  theme: 'daylight' | 'night' | 'light'; // main battle backdrop: navy, near-black, or white (light)
  blackout: boolean; // overrides scene with the idle/logo screen
  winnerDelay?: number; // seconds between the last ballot flipping over and the result lighting up (default 0.5)
  championDelay?: number; // seconds between the final's result lighting up and the champion popup (default 5)
  archEdge?: 'full' | 'dome'; // arch LED: full picture cut by the wall itself (default), or a smooth dome inside it
  bracketTheme?: 'light' | 'dark'; // knockout bracket scene (default dark)
  idleImageUrl?: string; // standby screen picture uploaded by an admin; empty = the built-in logo screen
  idleVideos?: StageVideo[]; // standby screen videos uploaded by admins; the LED downloads them all ahead of time
  idleVideoUrl?: string; // the one playing on the standby screen (wins over the picture); empty = no video
  updatedAt: number;
  updatedBy: string;
}

export type RoundStage = 'top32' | 'top16' | 'top8' | 'top4' | 'final';

export interface Judge {
  id: string; // 'gk-1' to 'gk-9'
  code: string; // 'GK 01' to 'GK 09'
  name: string; // e.g., 'GK 01 • T-Cat'
  judgeName?: string; // e.g., 'T-Cat'
  avatar?: string; // Ảnh avatar cận mặt (1:1)
  fullPhotoUrl?: string; // Ảnh full toàn thân / poster
  isOnline?: boolean;
}

export interface Dancer {
  id: string;
  sbd: string; // Số báo danh, cấp khi check-in: 'N001' (Newbie), 'P001' (Pro)
  checkedInAt?: number; // Thời điểm check-in tại bàn BTC
  panel?: 'A' | 'B'; // Bảng chấm Prelim, gán lúc check-in theo SBD chẵn/lẻ
  name: string; // e.g., 'BBOY T-REX'
  realName?: string;
  gender: 'male' | 'female'; // 'male' (Nam) hoặc 'female' (Nữ)
  crew?: string; // CLB / Đội
  category: CategoryType;
  avatarUrl?: string; // Ảnh avatar cận mặt
  halfBodyUrl?: string; // Ảnh nửa người (pose chiến đấu / cut-out), ảnh gốc duy nhất BTC tải lên
  avatarCrop?: { x: number; y: number; width: number; height: number }; // vùng cắt avatar (% ảnh nửa người)
  prelimScores: Record<string, number>; // judgeId -> score (0-100)
  tieBreak?: boolean; // đồng điểm ở ngưỡng Top 32: cả 8 GK chấm thêm 1 lượt
  tieBreakScores?: Record<string, number>; // judgeId -> score (0-100), 8 GK
  tieBreakTotal?: number; // tổng tie-break khi đủ 8 GK (tính ra, không lưu)
  judgesPick?: boolean; // tie-break vẫn hoà: BGK hội ý chọn thí sinh này đi tiếp, BTC nhập (xếp trên người cùng điểm)
  withdrawn?: boolean; // bỏ cuộc sau Prelim: giữ điểm nhưng không xếp hạng, không vào Top 32 (người kế tiếp được đôn lên)
  teamId?: string; // Chợ Thái pair prelim: this record is a team's entry (see domain/pairDraw)
  memberIds?: string[]; // ...and these are its two dancers
  /** Derived on the client, never stored: the two dancers of a pair entry, for their photos. */
  members?: Pick<Dancer, 'name' | 'avatarUrl'>[];
  prelimScoreTotal: number;
  prelimScoreAvg: number;
  prelimRank?: number;
  isQualifiedTop32?: boolean;
}

export interface Team2v2 {
  id: string;
  teamNumber: number; // 1 to 16
  name: string; // e.g. 'ĐỘI 01'
  dancer1: Dancer;
  dancer2: Dancer;
  teamPhotoUrl?: string; // Ảnh team 2 người
}

export interface BattleSide {
  id: string;
  name: string; // 'BBOY A' or 'ĐỘI 01'
  dancers: Dancer[];
  sbdText: string;
  teamPhotoUrl?: string;
}

export interface BattleRound {
  roundNumber: number;
  // judgeId -> side; 'hidden' = voted but not revealed yet (public copy read by guests and the LED)
  votes: Record<string, 'red' | 'blue' | 'draw' | 'hidden' | null>;
  redVotesCount: number;
  blueVotesCount: number;
  drawVotesCount?: number; // Draw votes (formats with draw votes)
  winner?: 'red' | 'blue' | 'draw' | null; // 'draw': as many Red as Blue votes (formats with draw votes)
  isConfirmed: boolean;
  isRevealed?: boolean; // Admin đã ấn nút công bố hiển thị màu giám khảo chọn
  isTieBreak?: boolean; // Hiệp phụ / Round Tie-break khi hòa
}

export interface BattleMatch {
  id: string;
  category: BracketId;
  stage: RoundStage;
  stageName: string; // 'Top 32', 'Top 16', 'Tứ kết (Top 8)', 'Bán kết (Top 4)', 'Chung kết'
  matchNumber: number; // 1, 2, ...
  title: string; // 'Top 16 đội • Trận 01'
  sideRed: BattleSide;
  sideBlue: BattleSide;
  totalRoundsRequired: number; // Newbie: 1 (top32/16/8) or 2 (top4/final). Pro 2v2: 2 (top16/8) or 4 (top4/final).
  currentRound: number;
  roundWinsRed: number;
  roundWinsBlue: number;
  rounds: BattleRound[];
  winnerSide?: 'red' | 'blue' | null;
  status: 'upcoming' | 'ongoing' | 'finished';
  forfeitSide?: 'red' | 'blue'; // that side withdrew (bỏ cuộc): the other one goes through without a battle
  victoryTriggerTimestamp?: number; // Timestamp when victory animation was triggered
  entranceTriggerTimestamp?: number; // Timestamp when team entrance animation was triggered
}

export interface PlaceholderConfig {
  maleAvatarUrl?: string;
  femaleAvatarUrl?: string;
  maleHalfBodyUrl?: string;
  femaleHalfBodyUrl?: string;
  team2v2Url?: string;
}

// Photos are stored in Cloudflare R2 (src/services/media.ts); this only holds the per-browser placeholder images.
export interface StorageConfig {
  placeholders: PlaceholderConfig;
}

export interface GoogleSheetConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  isConnected: boolean;
  lastSyncedAt?: string;
  isSyncing: boolean;
}
