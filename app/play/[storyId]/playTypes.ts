/** Shared types for the play page (moved out of page.tsx). */
import { RelicUnsealingCondition, RelicAwakenedForm, HeroineGuardTier, CompanionCoreMemory, AbilityDetail, CharacterVisualDNA, NpcKnowledgeMap, VisitedStoryNode } from "@/types/story";
import { StarRank, HeroStatus, FormationSlot, HeroCombatStats, StarfallOrigin, StarfallRole, StarfallFaction, LabyrinthState } from "@/types/starfall_labyrinth";
import { CombatStanceType } from "@/lib/progressionMechanics";
import { SovereignOrigin, ConduitType, PatronWing } from "@/types/sovereign_spire";
import { PortSolarisOrigin, FlairConduit, IslandFaction, BoardingHouseState, KeepsakeItem } from "@/types/port_solaris";
import { AshVelvetOrigin, AshVelvetApproach, AshVelvetCircle, AshVelvetHouseState } from "@/types/ash_and_velvet";
import { HeroineStatDeltaPill, ChatMessageSwipe } from "@/components/play/ChatMessageItem";
import { SystemState, TimelineScar, CausalCovenantState, CompanionFrictionState, ActiveStoryClashState } from "@/types/system";
import { type StorySummary } from "@/lib/storySummary";

export interface InventoryItem {
  id: string;
  name: string;
  type: "weapon" | "armor" | "relic" | "consumable" | "material";
  rarity: "common" | "uncommon" | "rare" | "relic" | "cursed";
  description: string;
  effect?: string;
  imageUrl?: string;
  isGiftable?: boolean;
  isAwakened?: boolean;
  unsealingCondition?: RelicUnsealingCondition;
  awakenedForm?: RelicAwakenedForm;
}

export interface Companion {
  id?: string;
  name: string;
  title: string;
  role?: string;
  gender?: "female" | "male" | "non-binary";
  color: string;
  personality?: string;
  values?: string[];
  dislikes?: string[];
  highCompatibility?: string[];
  guardTier?: HeroineGuardTier;
  unlockedCoreMemories?: string[];
  dynamicCoreMemories?: CompanionCoreMemory[];
  currentSentiment?: string;
  trustProgress?: number;
  armorCrackCount?: number;
  baseAffection?: number;
  affection: number;
  heartRateBpm?: number;
  affectionLevel?: number;
  lust?: number;
  sensitivity?: number;
  submission?: number;
  trust?: number;
  jealousy?: number;
  activeWardrobe?: string;
  wardrobeLabels?: Record<string, string>;
  wardrobeExpressions?: Record<string, Record<string, string>>;
  romancePath?: string;
  expressionKey: string;
  isPresent: boolean;
  encountered: boolean;
  relationshipStage?: "stranger" | "acquaintance" | "confidant" | "beloved" | "sworn_partner" | string;
  intimacyUnlocked?: boolean;
  milestonesReached?: number[];
  bespokeRomanceCgUrl?: string;
  seed?: number;
  baseImageUrl?: string;
  visualPrompt?: string;
  expressions?: Record<string, string>;
  starRank?: StarRank;
  baseStarRank?: StarRank;
  level?: number;
  exp?: number;
  maxExp?: number;
  heroStatus?: HeroStatus;
  formationSlot?: FormationSlot;
  combatStats?: HeroCombatStats;
  currentHp?: number;
  currentMp?: number;
  awakenings?: number;
  fallenOnFloor?: number;
  fallenCause?: string;
}

export interface PlayerStats {
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  exp: number;
  maxExp: number;
  str: number;
  dex: number;
  int: number;
}

export interface PlayerProfile {
  name: string;
  role: string;
  gender?: string;
  age?: string;
  height?: string;
  worldOrigin?: string;
  worldOriginDetails?: string;
  race?: string;
  racialTraits?: string[];
  level: number;
  stats: PlayerStats;
  gear: { weapon: string; armor: string; relic: string };
  gearImages?: Record<string, string>;
  abilities: string[];
  abilityDetails?: Record<string, AbilityDetail>;
  inventory: InventoryItem[];
  gold?: number;
  deathCount?: number;
  activeStance?: CombatStanceType;
  narrationStyle?: string;
  visualDescription?: string;
  visualDna?: CharacterVisualDNA;
  personality?: string;
  personalityTraits?: string[];
  behavioralTendencies?: Record<string, number>;
  pinnedMemories?: string[];
  unspentStatPoints?: number;
  sovereignOrigin?: SovereignOrigin | PortSolarisOrigin | StarfallOrigin | AshVelvetOrigin;
  conduit?: ConduitType | FlairConduit | StarfallRole | AshVelvetApproach;
  patronWing?: PatronWing | IslandFaction | StarfallFaction | AshVelvetCircle;
  matriculationRank?: number;
  semesterDebtQuota?: number;
  boardingHouse?: BoardingHouseState;
  factionStanding?: Record<IslandFaction, number>;
  equippedKeepsakes?: KeepsakeItem[];
  labyrinthState?: LabyrinthState;
  starRank?: StarRank;
  ashVelvetState?: AshVelvetHouseState;
}

export interface RoleplayState {
  speaker: string;
  dialogue: string;
  location: string;
  mood: string;
  bgImage: string;
  presentCompanions: string[];
  npcKnowledgeMap?: NpcKnowledgeMap;
}

export interface ChatMessage {
  id: string;
  sender: "user" | "character";
  speakerName: string;
  text: string;
  mechanics?: string | null;
  vitalsImpact?: {
    hpDelta: number;
    mpDelta: number;
    reason?: string | null;
  } | null;
  heroineStatDeltas?: HeroineStatDeltaPill[] | null;
  timestamp: string;
  avatarSrc?: string;
  isPending?: boolean;
  swipes?: ChatMessageSwipe[];
  activeSwipeIndex?: number;
  choicesSnapshot?: string[];
}

export interface SaveSlotData {
  slotId: number;
  savedAt: string;
  player: PlayerProfile;
  playerAvatar: string | null;
  gameState: RoleplayState;
  party: Companion[];
  memories: string[];
  chatLog: ChatMessage[];
  systemState?: SystemState;
  storyId?: string;
  storyTitle?: string;
  choices?: string[];
  visitedNodes?: VisitedStoryNode[];
  selectedPrologueId?: string;
  narrationStyle?: string;
  unlockedCompanions?: string[];
  timelineScars?: TimelineScar[];
  covenantState?: CausalCovenantState;
  frictionState?: CompanionFrictionState;
  activeClash?: ActiveStoryClashState | null;
  /** Condensed events older than the turn prompt's history window. */
  storySummary?: StorySummary | null;
}

/**
 * What a delete or rewind changed, kept for a few seconds so the player can undo it.
 * Both actions only touch the chat log, the speaker line and the choices.
 */
export interface StoryUndoSnapshot {
  message: string;
  detail?: string;
  chatLog: ChatMessage[];
  speaker: string;
  dialogue: string;
  choices: string[];
  /** The log right after the action; undo is refused once the story has moved on. */
  afterLogLength: number;
  afterLastId: string | undefined;
}
