/**
 * Mile RTD provider.
 * pbFloors writes GAM key-values onto adserverTargeting and ortb2Imp.ext.data.mile.
 * adxFloors pulls targeting from the runtime engine and sets mile_rtd.
 */
import { submodule } from '../src/hook.js';
import { loadExternalScript } from '../src/adloader.js';
import { MODULE_TYPE_RTD } from '../src/activities/modules.js';
import { auctionManager } from '../src/auctionManager.js';
import { deepSetValue, logError, logInfo } from '../src/utils.js';
import type { Bid } from '../src/bidfactory.ts';
import type { AllConsentData } from '../src/consentHandler.ts';
import type { AdUnitCode, ByAdUnit } from '../src/types/common.d.ts';
import type { TargetingMap } from '../src/targeting.ts';
import type { EventPayload } from '../src/events.ts';
import { EVENTS } from '../src/constants.ts';
import type { RTDProviderConfig, RtdProviderSpec } from './rtdModule/spec.ts';

export const GVLID = 1464;

export type ProductName = 'pbFloors' | 'adxFloors';
export type PbFloorsKey = 'adunitcode' | 'gpid';

export type PbFloorsConfig = {
  key?: PbFloorsKey;
  externalSignal?: boolean;
};

export type AdxFloorsConfig = {
  runtimeScriptUrl?: string;
  runtimeGlobalName?: string;
};

type ModuleParams = {
  products?: ProductName[];
  pbFloors?: PbFloorsConfig;
  adxFloors?: AdxFloorsConfig;
};

declare module './rtdModule/spec' {
  interface ProviderConfig {
    mile: {
      params?: ModuleParams;
    };
  }
}

type TargetingValue = string | number | boolean | Array<string | number | boolean>;
type TargetingByAdUnit = Record<string, TargetingValue>;
type RuntimeContext = {
  mode: 'auctionInit' | 'bidResponse';
  bidResponse?: Bid;
};

type AuctionSnapshot = {
  adUnitCodes: string[];
  [key: string]: unknown;
};

type FloorData = {
  skipped?: boolean;
  fetchStatus?: string;
  location?: string;
  modelVersion?: string;
};

type MediaTypeName = 'banner' | 'video' | 'native' | 'audio';

type SizeList = [number, number][] | [number, number];

type FloorMediaTypes = {
  banner?: { sizes?: SizeList };
  video?: { playerSize?: SizeList };
  native?: { image?: { sizes?: SizeList } };
  audio?: Record<string, unknown>;
};

type FlooredBid = {
  adUnitCode?: string;
  bidder?: string;
  bidId?: string;
  mediaTypes?: FloorMediaTypes;
  floorData?: FloorData;
  getFloor?: (opts: { mediaType: MediaTypeName; size: [number, number] }) => { floor?: number; currency?: string };
  ortb2Imp?: AdUnitLike['ortb2Imp'];
};

type BidderRequestLike = {
  bids?: FlooredBid[];
};

type BidReceivedLike = {
  adUnitCode?: string;
  ortb2Imp?: AdUnitLike['ortb2Imp'];
};

type AuctionDetails = {
  auctionId?: string;
  adUnitCodes: string[];
  adUnits: AdUnitLike[];
  bidderRequests: BidderRequestLike[];
  bidsReceived: BidReceivedLike[];
  [key: string]: unknown;
};

type AuctionLike = {
  getAdUnitCodes?: () => string[];
  getAdUnits?: () => unknown[];
  getBidRequests?: () => unknown[];
  getBidsReceived?: () => unknown[];
};

type AdUnitLike = {
  code?: string;
  mediaTypes?: FloorMediaTypes;
  bids?: FlooredBid[];
  ortb2Imp?: {
    ext?: {
      gpid?: string;
      data?: {
        pbadslot?: string;
        mile?: Record<string, string>;
        [key: string]: unknown;
      };
    };
  };
  adserverTargeting?: Record<string, TargetingValue>;
};

type FloorStatus = 'floored' | 'skipped' | 'zero';

/** Status, cohort, floor value, and refreshCount for one media type on an ad unit id. refreshCount is copied onto every format present in the auction; the rest is rewritten on each auctionInit. */
type AdUnitFloorState = {
  status?: FloorStatus;
  cohort?: string;
  value?: number;
  mileFloorsFlagValue?: string;
  refreshCount: number;
};

type AdUnitFloorStates = Partial<Record<MediaTypeName, AdUnitFloorState>>;

const MEDIA_TYPE_NAMES: readonly MediaTypeName[] = ['banner', 'video', 'native', 'audio'];

type MileRuntimeEngine = {
  getMileTargetingByAdUnit: (
    auctionSnapshot: AuctionSnapshot,
    context: RuntimeContext
  ) => TargetingByAdUnit | null | Promise<TargetingByAdUnit | null>;
};

type ExtractAuctionSnapshot = (auctionDetails: AuctionDetails) => AuctionSnapshot;

type MileRuntimeUtils = {
  extractAuctionSnapshot?: ExtractAuctionSnapshot;
};
type MileRtdProviderSpec = RtdProviderSpec<'mile'> & {
  onAuctionInitEvent?: (auctionDetails: Partial<AuctionDetails>) => void;
  onAuctionEndEvent?: (auctionDetails: Partial<AuctionDetails>) => void;
  onBidResponseEvent?: (
    bidResponse: Partial<Bid>,
    config: RTDProviderConfig<'mile'>,
    userConsent: AllConsentData
  ) => void;
};

const MODULE_NAME = 'realTimeData';
const SUBMODULE_NAME = 'mile';
const TARGETING_KEY = 'mile_rtd';
const LOG_PREFIX = '[mileRtdProvider]';
const DEFAULT_ENGINE_GLOBAL = 'mileRtdRuntime';

export const PREBID_FLOORED_GAM_KEY_NAME = 'mile_floors';
export const PREBID_FLOORED_GAM_VALUE_FLOORED = 'floored';
export const PREBID_FLOORED_GAM_VALUE_SKIPPED = 'skipped';
export const PREBID_FLOORED_GAM_VALUE_ZERO = 'zero';
export const PREBID_EMPTY_AUCTION_GAM_VALUE_TRUE = 'pb_empty_auc_true';
export const PREBID_EMPTY_AUCTION_GAM_VALUE_FALSE = 'pb_empty_auc_false';
export const MILE_AD_TYPE_KEY = 'mile_ad_type';
export const FLOORS_COHORT_KEY = 'flooring_cohorts';
export const EXTERNAL_SIGNAL_KEY = 'external_signal';
export const EXTERNAL_SIGNAL_MILE_COHORT = 'mile_cohort';
export const EXTERNAL_SIGNAL_OTHER_COHORT = 'other_cohort';
export const FLOORS_COHORT_FAILED = 'failed_mile';
export const FLOORS_COHORT_FLOORED_DYNAMIC = 'floored_dynamic_mile';
export const FLOORS_COHORT_FLOORED_PREFETCHED = 'floored_prefetched_mile';
export const FLOORS_COHORT_FLOORED_STATIC = 'floored_static_mile';
export const FLOORS_COHORT_SKIPPED = 'skipped_mile';
export const FLOORS_COHORT_FLOORED_OTHER = 'floored_other';
export const FLOORS_COHORT_SKIPPED_OTHER = 'skipped_other';

let moduleParams: ModuleParams = {};
let engineLoadPromise: Promise<boolean> | null = null;
/**
 * Session-long floor state, indexed by adUnitId (ad unit code, or gpid / pbadslot).
 * Each entry is a map of media type to AdUnitFloorState.
 * Kept across auctions so the same adUnitId can increment refreshCount (mile_ad_type fi → r-1 … r-4).
 * Status, cohort, and value are replaced on each initialiseAdUnitFloorState call.
 * Formats absent from the current auction are removed after the refresh count is read.
 */
let floorStates: Record<string, AdUnitFloorStates> = {};
/**
 * Per-auction join from Prebid adUnit.code to adUnitId.
 * Bid responses do not carry ortb2Imp/gpid — only adUnitCode — so finalizeAdUnitFloorState
 * cannot call getAdUnitId on bidsReceived when pbFloors.key is 'gpid'.
 * Written in initialiseAdUnitFloorState, read at finalize, deleted for that auctionId at the
 * end of onAuctionEndEvent (not inside finalize: getTargetingData runs first and also finalizes).
 * Nested by auctionId so overlapping requestBids that reuse a code do not clobber each other.
 */
let adUnitCodeToAdUnitId: Record<string, Record<string, string>> = {};

function hasProduct(name: ProductName): boolean {
  return Array.isArray(moduleParams.products) && moduleParams.products.includes(name);
}

function isExternalSignalPresent(): boolean {
  return moduleParams.pbFloors?.externalSignal !== false;
}

function getPbFloorsKey(): PbFloorsKey {
  return moduleParams.pbFloors?.key === 'gpid' ? 'gpid' : 'adunitcode';
}

/**
 * Resolve adUnitId for an ad unit or bid request.
 * pbFloors.key 'gpid' → ortb2Imp.ext.gpid, else pbadslot.
 * pbFloors.key 'adunitcode' (default) → ad unit code.
 * Do not pass bid responses here for gpid; they have no ortb2Imp.
 */
function getAdUnitId(unit: {
  code?: string;
  adUnitCode?: string;
  ortb2Imp?: AdUnitLike['ortb2Imp'];
}): string | null {
  if (getPbFloorsKey() === 'gpid') {
    return unit.ortb2Imp?.ext?.gpid || unit.ortb2Imp?.ext?.data?.pbadslot || null;
  }
  return unit.code || unit.adUnitCode || null;
}

function lookupFloorState(adUnit: AdUnitLike): AdUnitFloorStates | undefined {
  const adUnitId = getAdUnitId(adUnit);
  return adUnitId ? floorStates[adUnitId] : undefined;
}

function mediaTypesPresent(mediaTypes: FloorMediaTypes | undefined): MediaTypeName[] {
  if (!mediaTypes) return [];
  return MEDIA_TYPE_NAMES.filter(name => mediaTypes[name] != null);
}

function resolveMediaTypes(adUnit: AdUnitLike, bids: FlooredBid[]): MediaTypeName[] {
  const fromUnit = mediaTypesPresent(adUnit.mediaTypes);
  if (fromUnit.length) return fromUnit;
  const found = new Set<MediaTypeName>();
  bids.forEach(bid => {
    mediaTypesPresent(bid.mediaTypes).forEach(name => found.add(name));
  });
  const fromBids = MEDIA_TYPE_NAMES.filter(name => found.has(name));
  return fromBids.length ? fromBids : ['banner'];
}

function bidsForAdUnit(adUnit: AdUnitLike, bidderRequests: BidderRequestLike[]): FlooredBid[] {
  const bids: FlooredBid[] = [];
  bidderRequests.forEach(request => {
    (request.bids || []).forEach(bid => {
      if (adUnit.code && bid.adUnitCode === adUnit.code) bids.push(bid);
    });
  });
  return bids;
}

function readRefreshCount(states: AdUnitFloorStates | undefined): number | undefined {
  if (!states) return undefined;
  const entry = MEDIA_TYPE_NAMES.map(name => states[name]).find(state => state != null);
  return entry?.refreshCount;
}

function sizesFor(bid: FlooredBid, mediaType: MediaTypeName): SizeList | undefined {
  if (mediaType === 'banner') return bid.mediaTypes?.banner?.sizes;
  if (mediaType === 'video') return bid.mediaTypes?.video?.playerSize;
  if (mediaType === 'native') return bid.mediaTypes?.native?.image?.sizes;
  return undefined;
}

function hasSizes(size: SizeList | undefined): boolean {
  return !!size && size.length > 0;
}

function isRuntimeEngine(value: unknown): value is MileRuntimeEngine {
  return !!value && typeof (value as MileRuntimeEngine).getMileTargetingByAdUnit === 'function';
}

function getRuntimeEngine(): MileRuntimeEngine | null {
  const globalName = moduleParams.adxFloors?.runtimeGlobalName || DEFAULT_ENGINE_GLOBAL;
  const runtimeEngine = (window as unknown as Record<string, unknown>)?.[globalName];
  return isRuntimeEngine(runtimeEngine) ? runtimeEngine : null;
}

export function loadRuntimeScript(): Promise<boolean> {
  if (engineLoadPromise) return engineLoadPromise;
  const runtimeScriptUrl = moduleParams.adxFloors?.runtimeScriptUrl;
  if (!runtimeScriptUrl) return Promise.resolve(false);

  engineLoadPromise = new Promise<boolean>((resolve) => {
    loadExternalScript(runtimeScriptUrl, MODULE_TYPE_RTD, SUBMODULE_NAME, () => {
      logInfo(LOG_PREFIX, 'runtime script loaded', runtimeScriptUrl);
      resolve(true);
    }, undefined, undefined);
  }).catch((error: unknown) => {
    logError(LOG_PREFIX, 'unable to load runtime script', error);
    engineLoadPromise = null;
    return false;
  });
  return engineLoadPromise;
}

export function getTargetingFromRuntime(
  auctionSnapshot: AuctionSnapshot,
  context: RuntimeContext = { mode: 'auctionInit' }
): Promise<TargetingByAdUnit | null> {
  const runtimeEngine = getRuntimeEngine();
  if (!runtimeEngine) {
    logInfo(LOG_PREFIX, 'runtime engine missing getMileTargetingByAdUnit()');
    return Promise.resolve(null);
  }
  try {
    return Promise.resolve(runtimeEngine.getMileTargetingByAdUnit(auctionSnapshot, context));
  } catch (error: unknown) {
    logError(LOG_PREFIX, 'runtime engine failed while computing targeting', error);
    return Promise.resolve(null);
  }
}

function getAdUnitTargetingValue(adUnit: AdUnitLike, targetingByAdUnit: TargetingByAdUnit): TargetingValue | null {
  const targetingIdentifiers = [
    adUnit.code,
    adUnit.ortb2Imp?.ext?.gpid,
    adUnit.ortb2Imp?.ext?.data?.pbadslot,
  ];

  for (const identifier of targetingIdentifiers) {
    if (identifier != null && targetingByAdUnit[identifier] != null) {
      return targetingByAdUnit[identifier];
    }
  }

  return null;
}

export function setAdUnitTargeting(
  targetingByAdUnit: TargetingByAdUnit,
  adUnits: AdUnitLike[] = []
): boolean {
  if (!adUnits.length) {
    logInfo(LOG_PREFIX, 'auction ad units are unavailable, skipping adserver targeting');
    return false;
  }

  let appliedTargeting = false;
  adUnits.forEach((adUnit) => {
    const targetingValue = getAdUnitTargetingValue(adUnit, targetingByAdUnit);
    if (targetingValue == null) return;

    adUnit.adserverTargeting = Object.assign(adUnit.adserverTargeting || {}, {
      [TARGETING_KEY]: targetingValue,
    });
    appliedTargeting = true;
  });

  return appliedTargeting;
}

function buildAuctionDetailsFromAuction(auction: AuctionLike | undefined): AuctionDetails {
  return {
    adUnitCodes: auction?.getAdUnitCodes?.() || [],
    adUnits: (auction?.getAdUnits?.() || []) as AdUnitLike[],
    bidderRequests: (auction?.getBidRequests?.() || []) as BidderRequestLike[],
    bidsReceived: (auction?.getBidsReceived?.() || []) as BidReceivedLike[],
  };
}

function extractAuctionSnapshot(auctionDetails: AuctionDetails): AuctionSnapshot {
  const extractSnapshot = ((window as unknown as { mileRtdRuntimeUtils?: MileRuntimeUtils }).mileRtdRuntimeUtils)?.extractAuctionSnapshot;
  if (typeof extractSnapshot === 'function') {
    return extractSnapshot(auctionDetails);
  }
  return { adUnitCodes: auctionDetails.adUnitCodes || [] };
}

function applyRuntimeTargeting(
  auctionSnapshot: AuctionSnapshot,
  context: RuntimeContext,
  adUnits: AdUnitLike[] = []
): Promise<void> {
  return getTargetingFromRuntime(auctionSnapshot, context).then((targetingByAdUnit) => {
    if (targetingByAdUnit && Object.keys(targetingByAdUnit).length > 0) {
      setAdUnitTargeting(targetingByAdUnit, adUnits);
    }
  });
}

function getFloorStatusForBid(
  bid: FlooredBid,
  size: SizeList | undefined,
  mediaType: MediaTypeName
): { status: FloorStatus; value?: number } {
  const floors: { status: FloorStatus; value: number } = {
    status: PREBID_FLOORED_GAM_VALUE_ZERO,
    value: 0,
  };
  const sizes = !size || (Array.isArray(size) && size.length === 0)
    ? []
    : Array.isArray(size[0]) ? size as [number, number][] : [size as [number, number]];
  let hasFloorBeenFoundForBid = false;

  for (let k = 0; k < sizes.length; k++) {
    const currentSize = sizes[k];
    try {
      if (typeof bid.getFloor !== 'function') continue;
      const bidFloor = bid.getFloor({ mediaType, size: currentSize }) || {};
      if (Object.keys(bidFloor).length > 0) {
        if ((bidFloor.floor || 0) > 0.01) {
          floors.status = PREBID_FLOORED_GAM_VALUE_FLOORED;
          if ((bidFloor.floor || 0) > floors.value) floors.value = bidFloor.floor || 0;
          hasFloorBeenFoundForBid = true;
        } else if (!hasFloorBeenFoundForBid) {
          floors.status = PREBID_FLOORED_GAM_VALUE_ZERO;
        }
      } else if (!hasFloorBeenFoundForBid) {
        floors.status = PREBID_FLOORED_GAM_VALUE_ZERO;
      }
    } catch {
      if (!hasFloorBeenFoundForBid) floors.status = PREBID_FLOORED_GAM_VALUE_ZERO;
    }
  }

  return floors;
}

function resolveCohort(firstBid: FlooredBid | undefined, signalPresent: boolean): { skipped: boolean; cohort: string } {
  if (!firstBid?.floorData) {
    return {
      skipped: true,
      cohort: signalPresent ? FLOORS_COHORT_FAILED : FLOORS_COHORT_SKIPPED_OTHER,
    };
  }

  const floorData = firstBid.floorData;
  if (signalPresent) {
    if (floorData.skipped) {
      const isConsideredFailedFetch = floorData.fetchStatus === 'timeout' || floorData.fetchStatus === 'error';
      return {
        skipped: true,
        cohort: isConsideredFailedFetch ? FLOORS_COHORT_FAILED : FLOORS_COHORT_SKIPPED,
      };
    }
    if (floorData.fetchStatus === 'success' && floorData.location === 'fetch') {
      return { skipped: false, cohort: FLOORS_COHORT_FLOORED_DYNAMIC };
    }
    if (floorData.location === 'setConfig' && floorData.modelVersion !== 'mileDefault') {
      return { skipped: false, cohort: FLOORS_COHORT_FLOORED_PREFETCHED };
    }
    return { skipped: false, cohort: FLOORS_COHORT_FLOORED_STATIC };
  }

  if (floorData.skipped) {
    return { skipped: true, cohort: FLOORS_COHORT_SKIPPED_OTHER };
  }
  return { skipped: false, cohort: FLOORS_COHORT_FLOORED_OTHER };
}

function mileAdType(refreshCount: number): string {
  if (refreshCount === 0) return 'fi';
  if (refreshCount < 4) return `r-${refreshCount}`;
  return 'r-4';
}

function targetingKey(name: string, suffix: string): string {
  return suffix ? `${name}${suffix}` : name;
}

function targetingSuffix(mediaType: MediaTypeName, mediaTypes: MediaTypeName[]): string {
  if (mediaTypes.length < 2 || mediaType === 'banner') return '';
  return `_${mediaType}`;
}

export function buildMileTargeting(state: AdUnitFloorState, suffix = ''): Record<string, string> {
  const targeting: Record<string, string> = {};
  if (state.status !== undefined && state.mileFloorsFlagValue) {
    targeting[targetingKey(PREBID_FLOORED_GAM_KEY_NAME, suffix)] = state.mileFloorsFlagValue;
  }
  if (state.cohort !== undefined) {
    targeting[targetingKey(FLOORS_COHORT_KEY, suffix)] = state.cohort;
  }
  targeting[targetingKey(EXTERNAL_SIGNAL_KEY, suffix)] = isExternalSignalPresent()
    ? EXTERNAL_SIGNAL_MILE_COHORT
    : EXTERNAL_SIGNAL_OTHER_COHORT;
  targeting[targetingKey(MILE_AD_TYPE_KEY, suffix)] = mileAdType(state.refreshCount);
  return targeting;
}

function writeMileExtData(adUnit: AdUnitLike, targeting: Record<string, string>): void {
  if (!adUnit.ortb2Imp) adUnit.ortb2Imp = {};
  if (!adUnit.ortb2Imp.ext) adUnit.ortb2Imp.ext = {};
  if (!adUnit.ortb2Imp.ext.data) adUnit.ortb2Imp.ext.data = {};
  deepSetValue(adUnit, 'ortb2Imp.ext.data.mile', targeting);
}

export function initialiseAdUnitFloorState(auctionDetails: Partial<AuctionDetails> = {}): void {
  const adUnits = auctionDetails.adUnits || [];
  const bidderRequests = auctionDetails.bidderRequests || [];
  const firstBid = adUnits[0]?.bids?.[0];
  const { skipped, cohort } = resolveCohort(firstBid, isExternalSignalPresent());
  const hasMileFlooredAuction = cohort.includes('mile');
  // adUnitIds already seen in this auction's adUnits so a duplicate code/gpid does not increment refreshCount twice.
  const seenKeys = new Set<string>();
  const auctionCodeMap = auctionDetails.auctionId
    ? (adUnitCodeToAdUnitId[auctionDetails.auctionId] = adUnitCodeToAdUnitId[auctionDetails.auctionId] || {})
    : null;

  for (let i = 0; i < adUnits.length; i++) {
    const adUnit = adUnits[i];
    const adUnitId = getAdUnitId(adUnit);
    if (!adUnitId) continue;
    if (auctionCodeMap && adUnit.code) auctionCodeMap[adUnit.code] = adUnitId;
    const storedCount = readRefreshCount(floorStates[adUnitId]);
    const refreshCount = seenKeys.has(adUnitId)
      ? storedCount ?? 0
      : storedCount !== undefined
        ? storedCount + 1
        : 0;
    seenKeys.add(adUnitId);
    const mediaTypes = resolveMediaTypes(adUnit, bidsForAdUnit(adUnit, bidderRequests));
    const next: AdUnitFloorStates = {};
    mediaTypes.forEach(mediaType => {
      next[mediaType] = {
        status: skipped ? PREBID_FLOORED_GAM_VALUE_SKIPPED : undefined,
        cohort,
        value: undefined,
        refreshCount,
      };
    });
    floorStates[adUnitId] = next;
  }

  if (!skipped && hasMileFlooredAuction) {
    for (let i = 0; i < bidderRequests.length; i++) {
      const bids = bidderRequests[i].bids || [];
      for (let j = 0; j < bids.length; j++) {
        const bid = bids[j];
        const adUnitId = getAdUnitId(bid);
        const states = adUnitId ? floorStates[adUnitId] : undefined;
        if (!adUnitId || !states) continue;
        const declared = mediaTypesPresent(bid.mediaTypes);
        const mediaTypes = declared.length ? declared : MEDIA_TYPE_NAMES.filter(name => states[name]);
        mediaTypes.forEach(mediaType => {
          const formatState = states[mediaType];
          if (!formatState) return;
          const sizes = sizesFor(bid, mediaType);
          if (!hasSizes(sizes)) return;
          const currentFloorValue = formatState.value || 0;
          const { status, value } = getFloorStatusForBid(bid, sizes, mediaType);
          formatState.status = status;
          if (value !== undefined && currentFloorValue < value) {
            formatState.value = value;
          }
        });
      }
    }
  }
}

function finalizeAdUnitFloorState(auctionDetails: Partial<AuctionDetails> = {}): ByAdUnit<TargetingMap<any>> {
  const adUnits = auctionDetails.adUnits || [];
  const bidsReceived = auctionDetails.bidsReceived || [];
  // adUnitIds that got at least one bid this auction. From bidsReceived.adUnitCode, via adUnitCodeToAdUnitId when pbFloors.key is 'gpid'.
  const hasBidBeenReceived: Record<string, true> = {};
  const targeting: ByAdUnit<TargetingMap<any>> = {};
  const auctionCodeMap = auctionDetails.auctionId
    ? adUnitCodeToAdUnitId[auctionDetails.auctionId]
    : undefined;

  for (let i = 0; i < bidsReceived.length; i++) {
    const adUnitCode = bidsReceived[i].adUnitCode;
    if (!adUnitCode) continue;
    const adUnitId = getPbFloorsKey() === 'gpid'
      ? auctionCodeMap?.[adUnitCode]
      : adUnitCode;
    if (adUnitId) hasBidBeenReceived[adUnitId] = true;
  }

  for (let i = 0; i < adUnits.length; i++) {
    const adUnit = adUnits[i];
    const states = lookupFloorState(adUnit);
    if (!states) continue;
    const adUnitId = getAdUnitId(adUnit);
    const mediaTypes = MEDIA_TYPE_NAMES.filter(name => states[name]);
    const received = !!(adUnitId && hasBidBeenReceived[adUnitId]);
    const mileTargeting: Record<string, string> = {};
    mediaTypes.forEach(mediaType => {
      const state = states[mediaType];
      if (!state) return;
      if (state.status !== undefined) {
        state.mileFloorsFlagValue = `${state.status}_${
          received
            ? PREBID_EMPTY_AUCTION_GAM_VALUE_FALSE
            : PREBID_EMPTY_AUCTION_GAM_VALUE_TRUE
        }`;
      }
      Object.assign(mileTargeting, buildMileTargeting(state, targetingSuffix(mediaType, mediaTypes)));
    });
    writeMileExtData(adUnit, mileTargeting);
    if (adUnit.code) {
      targeting[adUnit.code] = mileTargeting;
    }
  }

  return targeting;
}

export function onAuctionInitEvent(auctionDetails: Partial<AuctionDetails> = {}): void {
  const snapshotDetails = auctionDetails.adUnitCodes?.length
    ? (auctionDetails as AuctionDetails)
    : buildAuctionDetailsFromAuction(
      auctionManager.index.getAuction({ auctionId: auctionManager.getLastAuctionId() }) as AuctionLike
    );
  if (!snapshotDetails.adUnitCodes?.length) return;

  if (hasProduct('pbFloors')) {
    initialiseAdUnitFloorState(snapshotDetails);
  }

  if (hasProduct('adxFloors')) {
    const auctionSnapshot = extractAuctionSnapshot(snapshotDetails);
    applyRuntimeTargeting(auctionSnapshot, { mode: 'auctionInit' }, snapshotDetails.adUnits as AdUnitLike[]);
  }
}

export function onAuctionEndEvent(auctionDetails: Partial<AuctionDetails> = {}): void {
  if (!hasProduct('pbFloors')) return;
  finalizeAdUnitFloorState(auctionDetails);
  if (auctionDetails.auctionId) delete adUnitCodeToAdUnitId[auctionDetails.auctionId];
}

export function getTargetingData(
  _adUnitCodes: AdUnitCode[],
  _config: RTDProviderConfig<'mile'>,
  _userConsent: AllConsentData,
  auction: EventPayload<typeof EVENTS.AUCTION_END>
): ByAdUnit<TargetingMap<any>> {
  if (!hasProduct('pbFloors')) return {};
  return finalizeAdUnitFloorState(auction as unknown as Partial<AuctionDetails>);
}

export function onBidResponseEvent(
  bidResponse: Partial<Bid>,
  _config: RTDProviderConfig<'mile'>,
  _userConsent: AllConsentData,
  auctionDetailsOverride?: Partial<AuctionDetails>
): void {
  if (!hasProduct('adxFloors')) return;
  const adUnitCode = bidResponse?.adUnitCode;
  if (!adUnitCode) return;
  const auctionDetails = auctionDetailsOverride || buildAuctionDetailsFromAuction(auctionManager.index.getAuction(bidResponse) as AuctionLike);
  const auctionSnapshot = extractAuctionSnapshot(auctionDetails as AuctionDetails);
  if (!auctionSnapshot.adUnitCodes?.includes(adUnitCode)) {
    auctionSnapshot.adUnitCodes = [...(auctionSnapshot.adUnitCodes || []), adUnitCode];
  }
  applyRuntimeTargeting(
    auctionSnapshot,
    { mode: 'bidResponse', bidResponse: bidResponse as Bid },
    auctionDetails.adUnits as AdUnitLike[]
  );
}

export function init(moduleConfig: RTDProviderConfig<'mile'>): boolean {
  moduleParams = moduleConfig?.params || {};
  floorStates = {};
  adUnitCodeToAdUnitId = {};
  engineLoadPromise = null;
  if (hasProduct('adxFloors') && moduleParams.adxFloors?.runtimeScriptUrl) {
    loadRuntimeScript();
  } else if (hasProduct('adxFloors')) {
    logInfo(LOG_PREFIX, 'runtimeScriptUrl not provided; runtime script will not load');
  }
  return true;
}

export const mileRtdSubmodule: MileRtdProviderSpec = {
  name: SUBMODULE_NAME,
  gvlid: GVLID,
  init,
  getTargetingData,
  onAuctionInitEvent,
  onAuctionEndEvent,
  onBidResponseEvent: (bidResponse, config, userConsent) => onBidResponseEvent(bidResponse, config, userConsent),
};

export const __testing__ = {
  setModuleParams(params?: ModuleParams): void {
    moduleParams = params || {};
    engineLoadPromise = null;
    floorStates = {};
    adUnitCodeToAdUnitId = {};
  },
  getFloorStates(): Record<string, AdUnitFloorStates> {
    return floorStates;
  },
};

submodule(MODULE_NAME, mileRtdSubmodule);
