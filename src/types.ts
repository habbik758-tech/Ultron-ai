export type TabId =
  | 'ultron'
  | 'chat'
  | 'vision'
  | 'pilot'
  | 'workflows'
  | 'agents'
  | 'dashboard'
  | 'sources'
  | 'logs'
  | 'started'
  | 'settings';

export type SourcesSubTab = 'reminders' | 'memory' | 'brief' | 'docs' | 'connectors';

export type Language = 'Hinglish' | 'English' | 'Hindi';

export type AssistantMode = 'balanced' | 'fast' | 'concise';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export type Look = 'orb' | 'humanoid';

export type OrbStyle = 'neural' | 'classic';

export type OrbStatus = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

export type PriorityLevel = 'low' | 'normal' | 'high';

export type MemoryCategory = 'preference' | 'fact' | 'work' | 'personal';

export const ACCENTS = {
  ultron: { label: 'Ultron red', c: '#ff2a1f' },
  neon: { label: 'Neon blue', c: '#2f9bff' },
  arc: { label: 'Arc cyan', c: '#3ee6ff' },
  crimson: { label: 'Crimson', c: '#ff4d5e' },
  gold: { label: 'Gold', c: '#ffc247' },
  emerald: { label: 'Emerald', c: '#3dffa8' },
  violet: { label: 'Violet', c: '#b388ff' },
} as const;

export type AccentKey = keyof typeof ACCENTS;

export interface Reminder {
  id: string;
  title: string;
  dueLabel: string;
  priority: PriorityLevel;
  done: boolean;
  createdAt: number;
}

export interface MemoryItem {
  id: string;
  note: string;
  category: MemoryCategory;
  createdAt: number;
}

export interface UploadedDoc {
  id: string;
  name: string;
  size: number;
  text: string;
  uploadedAt: number;
}

export interface PendingAction {
  id: string;
  tool: 'create_reminder' | 'save_memory' | 'start_timer' | 'open_quick_tool';
  title: string;
  summary: string;
  args: Record<string, string | number>;
  status?: 'pending' | 'approved' | 'rejected';
}

export interface SourceCitation {
  url: string;
  title?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  pendingActions?: PendingAction[];
  sources?: SourceCitation[];
  error?: boolean;
  latencyMs?: number;
  instant?: boolean;
}

export interface MorningBriefData {
  brief: string;
  sources: SourceCitation[];
  generatedAt: string;
  city: string;
  liveSearchUsed?: boolean;
}

export interface AgentItem {
  id: string;
  name: string;
  description: string;
  schedule: string;
  prompt: string;
  enabled: boolean;
  lastRunAt?: number;
  lastOutput?: string;
  runCount: number;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  category: 'voice' | 'instant' | 'ai' | 'tool' | 'pilot' | 'workflow' | 'agent' | 'system';
  message: string;
  latencyMs?: number;
}

export interface PilotStep {
  id: string;
  title: string;
  detail: string;
  kind: 'reminder' | 'memory' | 'timer' | 'brief' | 'note';
  status: 'pending' | 'approved' | 'skipped' | 'stopped';
  payload?: Record<string, string | number>;
}

export interface PilotSession {
  id: string;
  goal: string;
  createdAt: number;
  active: boolean;
  steps: PilotStep[];
}

export interface VoiceIdProfile {
  enrolled: boolean;
  samples: number;
  avgEnergy: number;
  threshold: number;
  enrolledAt: number;
}

export type VoiceEngine = 'ultron' | 'browser';

export type UltronVoiceName = 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';

export interface UltronSettings {
  userName: string;
  callMe: string;
  city: string;
  wakeWord: string;
  language: Language;
  mode: AssistantMode;
  thinkingLevel: ThinkingLevel;
  accent: AccentKey;
  look: Look;
  orbStyle: OrbStyle;
  voiceEngine: VoiceEngine;
  ultronVoice: UltronVoiceName;
  ultronFx: number; // 0 = clean, 1 = default Ultron, 2 = heavy metal
  rate: number;
  autoSpeak: boolean;
  webSearch: boolean;
  handsFreeWake: boolean;
  bargeIn: boolean;
  sensitivity: number; // 1..5
  pauseMs: number;
}

export interface ActiveTimer {
  label: string;
  remainingSeconds: number;
  totalSeconds: number;
  running: boolean;
}
