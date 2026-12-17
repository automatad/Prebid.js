import { ACTIVITY_TRANSMIT_EIDS, ACTIVITY_TRANSMIT_UFPD } from '../src/activities/activities.js';
import { activityParams } from '../src/activities/activityParams.js';
import { isActivityAllowed } from '../src/activities/rules.js';
import { MODULE_TYPE_BIDDER } from '../src/activities/modules.js';
import { type ExtendedResponse, type BidderSpec, registerBidder } from '../src/adapters/bidderFactory.js';
import type { BidRequest, BidderRequest } from '../src/adapterManager.js';
import { getJsonLdKeywords } from '../src/fpd/enrichment.js';
import { AUDIO, BANNER, NATIVE, VIDEO } from '../src/mediaTypes.js';
import { getGlobal } from '../src/prebidGlobal.js';
import { getStorageManager } from '../src/storageManager.js';
import { deepSetValue, generateUUID, getWindowTop, inIframe, isGptPubadsDefined } from '../src/utils.js';
import { getAdUnitElement } from '../src/utils/adUnits.js';
import { isPlainObject } from '../src/utils/objects.js';
import { getWinDimensions } from '../src/utils/winDimensions.js';
import { ortbConverter } from '../libraries/ortbConverter/converter.js';
import { isAutoplayEnabled } from '../libraries/autoplayDetection/autoplay.js';
import { getBoundingClientRect } from '../libraries/boundingClientRect/boundingClientRect.js';
import { getConnectionInfo, getConnectionType } from '../libraries/connectionInfo/connectionUtils.js';
import { detectWalletsPresence } from '../libraries/cryptoUtils/wallets.js';
import { getDevicePixelRatio } from '../libraries/devicePixelRatio/devicePixelRatio.js';
import { isFingerprintingApiDisabled } from '../libraries/fingerprinting/fingerprinting.js';
import { getGptSlotForAdUnitCode } from '../libraries/gptUtils/gptUtils.js';
import { getHLen } from '../libraries/navigatorData/navigatorData.js';
import { getCurrencyFromBidderRequest } from '../libraries/ortb2Utils/currency.js';
import { getViewability, getViewportOffset, isViewabilityMeasurable } from '../libraries/percentInView/percentInView.js';
import { getPlacementPositionUtils } from '../libraries/placementPositionInfo/placementPositionInfo.js';
import { getTimeZone } from '../libraries/timezone/timezone.js';
import { isSeleniumDetected, isWebdriverEnabled } from '../libraries/webdriver/webdriver.js';
import type { ORTBImp, ORTBRequest } from '../src/types/ortb/request.d.ts';

/**
 * `metronId` is required. Optional `placementId` is sent as `imp.ext.placementId` and fills an empty `imp.tagid`.
 */
export interface MetronBidParams {
  metronId: string;
  placementId?: string;
}

declare module '../src/adUnits' {
  interface BidderParams {
    metron: MetronBidParams;
  }
}

const BIDDER_CODE = 'metron';
const ENDPOINT = 'https://bid.mtrnx.com/v1/request';
const USER_ID_KEY = 'metron_uid';
const USER_ID_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

export const storage = getStorageManager({ bidderCode: BIDDER_CODE });
const DEFAULT_TTL = 300;
// Ignore a clock skew that would report more than a minute of pre-request time.
const MAX_AUCTION_ELAPSED_MS = 60000;

const converter = ortbConverter<typeof BIDDER_CODE>({
  context: {
    netRevenue: true,
    ttl: DEFAULT_TTL,
  },
  imp(buildImp, bidRequest, context) {
    const imp = buildImp(bidRequest, context);
    addViewability(imp, bidRequest);
    addSlot(imp, bidRequest);
    addAuctionCounts(imp, bidRequest);
    addImpSignals(imp, bidRequest);
    return imp;
  },
  request(buildRequest, imps, bidderRequest, context) {
    const request = buildRequest(imps, bidderRequest, context);
    addClientSignals(request, bidderRequest, context.bidRequests);
    return request;
  },
});

type MetronBid = BidRequest<typeof BIDDER_CODE>;

function readPath(target: object, path: string): unknown {
  let node: unknown = target;
  for (const key of path.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

function definedRecord(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value != null && value !== ''));
}

// Fills a missing leaf. When both sides are objects, fills only the keys the publisher left empty.
function fillMissing(target: object, path: string, value: unknown) {
  if (value == null || value === '') return;
  const current = readPath(target, path);
  if (current == null) {
    deepSetValue(target, path, value);
    return;
  }
  if (!isPlainObject(current) || !isPlainObject(value)) return;
  Object.entries(value).forEach(([key, child]) => fillMissing(current, key, child));
}

function topWindow(): Window {
  try {
    return getWindowTop();
  } catch (e) {
    return window;
  }
}

// This Prebid version has no page-detail activity, so the top document is read directly.
function pageDocument(): Document | null {
  try {
    return topWindow().document;
  } catch (e) {
    return null;
  }
}

function pageMeta(doc: Document, attr: string, value: string): string {
  const meta = doc.head?.querySelector(`meta[${attr}="${value.replace(/["\\]/g, '\\$&')}"]`);
  return (meta as HTMLMetaElement | null)?.content || '';
}

function clientSection(request: ORTBRequest): 'site' | 'app' | 'dooh' {
  if (request.app) return 'app';
  if (request.dooh) return 'dooh';
  return 'site';
}

function paramString(bid: MetronBid, key: keyof MetronBidParams): string | undefined {
  const value = bid.params?.[key];
  return typeof value === 'string' && value ? value : undefined;
}

function metronIdOf(bids: MetronBid[]): string | undefined {
  for (const bid of bids) {
    const id = paramString(bid, 'metronId');
    if (id) return id;
  }
}

function elementSize(imp: ORTBImp, bid: MetronBid): { w?: number, h?: number } {
  const format = imp.banner?.format?.[0];
  if (format?.w && format?.h) return { w: format.w, h: format.h };
  const sizes = bid.mediaTypes?.banner?.sizes || bid.mediaTypes?.video?.playerSize;
  const first = Array.isArray(sizes) ? sizes[0] : undefined;
  const pair = Array.isArray(first) ? first : (Array.isArray(sizes) && typeof first === 'number' ? sizes : undefined);
  if (Array.isArray(pair) && pair.length >= 2) {
    return { w: Number(pair[0]), h: Number(pair[1]) };
  }
  return {};
}

function addViewability(imp: ORTBImp, bid: MetronBid) {
  if (imp.metric?.some(metric => metric.type === 'viewability')) return;
  let element: HTMLElement | null;
  try {
    element = getAdUnitElement(bid);
  } catch (e) {
    return;
  }
  if (!element || !isViewabilityMeasurable(element)) return;
  const amount = getViewability(element, getWindowTop(), elementSize(imp, bid));
  if (typeof amount !== 'number' || Number.isNaN(amount)) return;
  const metric = { type: 'viewability', value: Math.round(amount) / 100, vendor: 'prebid' };
  imp.metric = (imp.metric || []).concat(metric);
}

function addSlot(imp: ORTBImp, bid: MetronBid) {
  if (readPath(imp, 'ext.slot') != null) return;
  try {
    const info = getPlacementPositionUtils().getPlacementInfo(bid) as {
      DistanceToView?: number;
      PlacementPercentView?: number;
      ElementHeight?: number;
      AuctionsCount?: number;
    };
    deepSetValue(imp, 'ext.slot', {
      distanceToView: info.DistanceToView,
      percentInView: info.PlacementPercentView,
      h: info.ElementHeight,
      auctionsCount: info.AuctionsCount,
    });
  } catch (e) {
    // Slot geometry is optional when the ad unit element or top window cannot be read.
  }
}

function addAuctionCounts(imp: ORTBImp, bid: MetronBid) {
  if (readPath(imp, 'ext.auction') != null) return;
  const auction: { bidRequests?: number, bidderRequests?: number, bidderWins?: number } = {};
  if (typeof bid.bidRequestsCount === 'number') auction.bidRequests = bid.bidRequestsCount;
  if (typeof bid.bidderRequestsCount === 'number') auction.bidderRequests = bid.bidderRequestsCount;
  if (typeof bid.bidderWinsCount === 'number') auction.bidderWins = bid.bidderWinsCount;
  if (Object.keys(auction).length) deepSetValue(imp, 'ext.auction', auction);
}

const WALLET_GLOBALS = [
  'ethereum', 'web3', 'cardano', 'BinanceChain', 'solana', 'tron', 'tronLink', 'tronWeb',
  'starknet_argentX', 'walletLinkExtension', 'coinbaseWalletExtension', '__venom', 'martian',
  'razor', 'razorWallet', 'ic', 'cosmos', 'ronin', 'starknet_braavos', 'XverseProviders',
  'compass', 'solflare', 'solflareWalletStandardInitialized', 'sender', 'rainbow',
];

function addNetwork(request: ORTBRequest) {
  const info = getConnectionInfo();
  if (!info) return;
  fillMissing(request, 'device.connectiontype', getConnectionType());
  const connection = definedRecord({
    type: info.type,
    effectiveType: info.effectiveType,
    downlink: info.downlink,
    downlinkMax: info.downlinkMax,
    rtt: info.rtt,
    saveData: info.saveData,
    bandwidth: info.bandwidth,
  });
  if (!Object.keys(connection).length) return;
  fillMissing(request, 'device.ext.connection', connection);
  fillMissing(request, 'device.ext.net', connection);
}

function addScreen(request: ORTBRequest) {
  if (isFingerprintingApiDisabled('screen')) return;
  try {
    const screen = topWindow().screen;
    if (!screen) return;
    fillMissing(request, 'device.ext.availW', screen.availWidth);
    fillMissing(request, 'device.ext.availH', screen.availHeight);
    fillMissing(request, 'device.ext.colorDepth', screen.colorDepth);
    fillMissing(request, 'device.ext.pixelDepth', screen.pixelDepth);
    const angle = screen.orientation?.angle;
    if (typeof angle === 'number') fillMissing(request, 'device.ext.orientation', angle);
  } catch (e) {
    // Screen details stay off the request when the top window cannot be read.
  }
}

function addVisibility(request: ORTBRequest) {
  try {
    const doc = topWindow().document;
    fillMissing(request, 'device.ext.visibilityState', doc.visibilityState);
    fillMissing(request, 'device.ext.documentHidden', doc.hidden);
  } catch (e) {
    // Visibility is omitted when the top document is not readable.
  }
}

function addPerf(request: ORTBRequest) {
  try {
    const timing = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const perf: Record<string, number> = { nowMs: performance.now() };
    if (timing) {
      perf.navigationStart = Math.round(performance.timeOrigin + timing.startTime);
      if (Number.isFinite(timing.responseStart)) perf.ttfbMs = Math.round(timing.responseStart);
      if (Number.isFinite(timing.domInteractive)) perf.domInteractiveMs = Math.round(timing.domInteractive);
    }
    fillMissing(request, 'device.ext.perfTiming', perf);
  } catch (e) {
    // Navigation timing is optional.
  }
}

function addDeviceClient(request: ORTBRequest) {
  const nav = topWindow().navigator;
  const pxratio = getDevicePixelRatio();
  if (typeof pxratio === 'number' && Number.isFinite(pxratio)) fillMissing(request, 'device.pxratio', pxratio);
  addNetwork(request);
  fillMissing(request, 'device.geo.utcoffset', -new Date().getTimezoneOffset());
  fillMissing(request, 'device.ext.timezone', getTimeZone());
  fillMissing(request, 'device.ext.timezoneOffset', new Date().getTimezoneOffset());
  const historyLength = getHLen();
  if (typeof historyLength === 'number') fillMissing(request, 'device.ext.historyLength', historyLength);
  fillMissing(request, 'device.ext.webdriver', {
    navigatorWebdriver: isWebdriverEnabled(),
    seleniumDetected: isSeleniumDetected(),
  });
  fillMissing(request, 'device.js', 1);
  fillMissing(request, 'device.ext.clientTimestamp', Math.floor(Date.now() / 1000));
  if (nav?.language) fillMissing(request, 'device.langb', nav.language);
  if (nav?.languages?.length) fillMissing(request, 'device.ext.languages', Array.from(nav.languages));
  if (nav) {
    fillMissing(request, 'device.ext.hardware', definedRecord({
      hardwareConcurrency: nav.hardwareConcurrency,
      deviceMemory: (nav as Navigator & { deviceMemory?: number }).deviceMemory,
      maxTouchPoints: nav.maxTouchPoints,
      ontouchstart: 'ontouchstart' in topWindow(),
      platform: nav.platform,
      vendor: nav.vendor,
      cookieEnabled: nav.cookieEnabled,
    }));
  }
  addScreen(request);
  addVisibility(request);
  addPerf(request);
}

function walletSignal() {
  let providers: string[] = [];
  try {
    const win = topWindow() as Window & Record<string, unknown>;
    providers = WALLET_GLOBALS.filter(name => typeof win[name] !== 'undefined');
  } catch (e) {
    // Provider names stay empty when the top window cannot be read.
  }
  const hasWallet = providers.length > 0 || detectWalletsPresence() === 1;
  return { hasWallet, providers };
}

function adDensity(): { servedAdsCount: number, adsTotalSurface: number } | undefined {
  if (!isGptPubadsDefined()) return;
  const slots = window.googletag.pubads().getSlots?.() || [];
  if (!slots.length) return;
  let surface = 0;
  slots.forEach(slot => {
    const sizes = (slot as { getSizes?: () => Array<{ getWidth?: () => number, getHeight?: () => number } | number[]> }).getSizes?.() || [];
    sizes.forEach(size => {
      const sized = size as { getWidth?: () => number, getHeight?: () => number } | number[];
      const width = !Array.isArray(sized) && typeof sized.getWidth === 'function' ? sized.getWidth() : (sized as number[])[0];
      const height = !Array.isArray(sized) && typeof sized.getHeight === 'function' ? sized.getHeight() : (sized as number[])[1];
      if (typeof width === 'number' && typeof height === 'number') surface += width * height;
    });
  });
  return { servedAdsCount: slots.length, adsTotalSurface: surface };
}

function addPageSignals(request: ORTBRequest, bidderRequest: BidderRequest<typeof BIDDER_CODE>) {
  if (clientSection(request) !== 'site') return;
  const referer = bidderRequest.refererInfo;
  if (referer) {
    fillMissing(request, 'site.ext.numIframes', referer.numIframes);
    fillMissing(request, 'site.ext.reachedTop', referer.reachedTop);
    fillMissing(request, 'site.ext.isAmp', referer.isAmp);
    fillMissing(request, 'site.ext.canonicalUrl', referer.canonicalUrl);
    fillMissing(request, 'site.ext.topmostLocation', referer.topmostLocation);
    fillMissing(request, 'site.ext.frames', definedRecord({
      reachedTop: referer.reachedTop,
      inIframe: inIframe(),
      numIframes: referer.numIframes,
      isAmp: referer.isAmp,
      refererStack: referer.stack?.length ? referer.stack : undefined,
    }));
  }
  const detail: Record<string, unknown> = {};
  if (referer?.canonicalUrl) detail.canonicalUrl = referer.canonicalUrl;
  if (referer?.topmostLocation) detail.topmostLocation = referer.topmostLocation;
  if (referer?.location) detail.location = referer.location;
  const doc = pageDocument();
  if (doc) {
    const title = doc.title || '';
    const ogTitle = pageMeta(doc, 'property', 'og:title');
    const description = pageMeta(doc, 'name', 'description');
    const ogDescription = pageMeta(doc, 'property', 'og:description');
    const keywords = pageMeta(doc, 'name', 'keywords');
    const ogUrl = pageMeta(doc, 'property', 'og:url');
    if (title) {
      detail.title = title;
      fillMissing(request, 'site.content.title', title);
    }
    if (ogTitle) detail.ogTitle = ogTitle;
    if (description) detail.metaDescription = description;
    if (ogDescription) detail.ogDescription = ogDescription;
    if (keywords) detail.metaKeywords = keywords.split(',').map(keyword => keyword.trim()).filter(Boolean);
    const jsonLd = getJsonLdKeywords();
    if (jsonLd?.length) detail.jsonLdKeywords = jsonLd;
    if (doc.characterSet) detail.charset = doc.characterSet;
    const nodes = doc.getElementsByTagName('*').length;
    if (nodes) detail.domComplexity = nodes;
    const scrollWidth = getWinDimensions().document?.documentElement?.scrollWidth;
    const scrollHeight = getWinDimensions().document?.documentElement?.scrollHeight;
    if (scrollWidth || scrollHeight) detail.pageDimensions = { scrollWidth, scrollHeight };
    const density = adDensity();
    if (density) detail.adDensity = density;
    if (doc.documentElement?.lang) fillMissing(request, 'site.ext.data.documentLang', doc.documentElement.lang);
    if (ogUrl) fillMissing(request, 'site.ext.ogUrl', ogUrl);
  }
  fillMissing(request, 'site.ext.pageDetail', detail);
}

function promoteOrtb26(request: ORTBRequest) {
  const schain = readPath(request, 'source.ext.schain');
  if (schain) fillMissing(request, 'source.schain', schain);
  const eids = readPath(request, 'user.ext.eids');
  if (eids) fillMissing(request, 'user.eids', eids);
  const gdpr = readPath(request, 'regs.ext.gdpr');
  if (gdpr != null) fillMissing(request, 'regs.gdpr', gdpr);
  const usPrivacy = readPath(request, 'regs.ext.us_privacy');
  if (usPrivacy) fillMissing(request, 'regs.us_privacy', usPrivacy);
  const gpp = readPath(request, 'regs.ext.gpp');
  if (gpp) fillMissing(request, 'regs.gpp', gpp);
  const gppSid = readPath(request, 'regs.ext.gpp_sid');
  if (gppSid) fillMissing(request, 'regs.gpp_sid', gppSid);
}

function addClientSignals(request: ORTBRequest, bidderRequest: BidderRequest<typeof BIDDER_CODE>, bids: MetronBid[]) {
  addDeviceClient(request);
  const section = clientSection(request);
  const metronId = metronIdOf(bids);
  fillMissing(request, 'ext.metron.metronId', metronId);
  fillMissing(request, `${section}.publisher.id`, metronId);
  addPageSignals(request, bidderRequest);
  promoteOrtb26(request);

  const wallets = walletSignal();
  fillMissing(request, 'user.ext.wallets', wallets);
  fillMissing(request, 'ext.wallets', wallets.hasWallet ? 1 : 0);
  const rawIds = bids.map(bid => (bid as MetronBid & { userId?: object }).userId).find(isPlainObject);
  if (rawIds) fillMissing(request, 'user.ext.rawUserIds', rawIds);
  const storedUserId = metronUserId(bidderRequest.bidderCode);
  if (storedUserId) fillMissing(request, 'user.ext.metronId', storedUserId);
  const bidEids = bids.map(bid => (bid as MetronBid & { userIdAsEids?: unknown }).userIdAsEids).find(Array.isArray);
  if (bidEids) {
    fillMissing(request, 'user.ext.eids', bidEids);
    fillMissing(request, 'user.eids', bidEids);
  }

  const auctionStart = bidderRequest.auctionStart;
  if (typeof auctionStart === 'number' && Number.isFinite(auctionStart)) {
    const elapsed = Math.round(Date.now() - auctionStart);
    if (elapsed >= 0 && elapsed <= MAX_AUCTION_ELAPSED_MS) fillMissing(request, 'ext.auctionElapsedMs', elapsed);
  }
  const currency = getCurrencyFromBidderRequest(bidderRequest);
  if (currency) fillMissing(request, 'cur', [currency]);
  fillMissing(request, 'ext.prebid.channel', { name: 'pbjs', version: '$prebid.version$' });
  fillMissing(request, 'ext.prebid.adapter', BIDDER_CODE);
  fillMissing(request, 'ext.prebid.auctionId', bidderRequest.auctionId);
  fillMissing(request, 'ext.prebid.bidderRequestId', bidderRequest.bidderRequestId);
  fillMissing(request, 'ext.prebid.pageViewId', bidderRequest.pageViewId);
  fillMissing(request, 'ext.prebid.auctionStart', auctionStart);
  const installed = getGlobal().installedModules;
  if (installed?.length) fillMissing(request, 'ext.prebid.runtime.installedModules', installed.slice());
  const adUnits = new Set(bids.map(bid => bid.adUnitCode).filter(Boolean));
  if (adUnits.size) fillMissing(request, 'ext.prebid.runtime.adUnitCount', adUnits.size);
}

function userIdAllowed(bidderCode: string) {
  const params = activityParams(MODULE_TYPE_BIDDER, bidderCode || BIDDER_CODE);
  return isActivityAllowed(ACTIVITY_TRANSMIT_EIDS, params) && isActivityAllowed(ACTIVITY_TRANSMIT_UFPD, params);
}

function readStoredUserId(): string {
  try {
    if (storage.localStorageIsEnabled()) {
      const stored = storage.getDataFromLocalStorage(USER_ID_KEY);
      if (typeof stored === 'string' && stored) return stored;
    }
  } catch (e) {}
  try {
    if (storage.cookiesAreEnabled()) {
      const stored = storage.getCookie(USER_ID_KEY);
      if (typeof stored === 'string' && stored) return stored;
    }
  } catch (e) {}
  return '';
}

function writeStoredUserId(id: string) {
  try {
    if (storage.localStorageIsEnabled()) storage.setDataInLocalStorage(USER_ID_KEY, id);
  } catch (e) {}
  try {
    if (storage.cookiesAreEnabled()) {
      const expires = new Date(Date.now() + USER_ID_MAX_AGE_MS).toUTCString();
      storage.setCookie(USER_ID_KEY, id, expires, 'Lax');
    }
  } catch (e) {}
}

function metronUserId(bidderCode: string): string {
  if (!userIdAllowed(bidderCode)) return '';
  try {
    const existing = readStoredUserId();
    const id = existing || generateUUID();
    writeStoredUserId(id);
    return readStoredUserId() === id ? id : '';
  } catch (e) {
    return '';
  }
}

function addCounters(imp: ORTBImp, bid: MetronBid) {
  fillMissing(imp, 'ext.counters', definedRecord({
    auctionsCount: bid.auctionsCount,
    bidRequestsCount: bid.bidRequestsCount,
    bidderRequestsCount: bid.bidderRequestsCount,
    bidderWinsCount: bid.bidderWinsCount,
  }));
}

function addGeometry(imp: ORTBImp, bid: MetronBid) {
  if (readPath(imp, 'ext.geometry') != null) return;
  let element: HTMLElement | null;
  try {
    element = getAdUnitElement(bid);
  } catch (e) {
    return;
  }
  if (!element) return;
  try {
    const rect = getBoundingClientRect(element);
    if (!rect) return;
    const offset = getViewportOffset();
    const top = rect.top + offset.y;
    const left = rect.left + offset.x;
    const amount = isViewabilityMeasurable(element) ? getViewability(element, getWindowTop(), elementSize(imp, bid)) : undefined;
    const percent = typeof amount === 'number' && !Number.isNaN(amount) ? Math.round(amount) : undefined;
    deepSetValue(imp, 'ext.geometry', definedRecord({
      boundingRect: {
        top,
        left,
        bottom: top + rect.height,
        right: left + rect.width,
        width: rect.width,
        height: rect.height,
      },
      percentInView: percent,
      isElementInViewport: typeof percent === 'number' ? percent > 0 : undefined,
      intersectionRatio: typeof percent === 'number' ? percent / 100 : undefined,
      aboveTheFold: top < (getWinDimensions().innerHeight || 0) && (top + rect.height) > 0,
      scrollX: getWinDimensions().scrollX,
      scrollY: getWinDimensions().scrollY,
    }));
  } catch (e) {
    // Slot geometry is optional when the element cannot be measured.
  }
}

function addGpt(imp: ORTBImp, bid: MetronBid) {
  try {
    const slot = getGptSlotForAdUnitCode(bid.adUnitCode);
    if (slot) {
      const path = slot.getAdUnitPath?.();
      fillMissing(imp, 'ext.gpt.adUnitPath', path);
      fillMissing(imp, 'ext.gpt.elementId', slot.getSlotElementId?.());
      if (typeof slot.getTargetingMap === 'function') fillMissing(imp, 'ext.gpt.slotTargeting', slot.getTargetingMap());
      if (path) {
        fillMissing(imp, 'ext.data.pbadslot', path);
        fillMissing(imp, 'ext.data.adserver', { name: 'gam', adslot: path });
      }
    }
    if (!isGptPubadsDefined()) return;
    const pubads = window.googletag.pubads();
    const keys = typeof pubads.getTargetingKeys === 'function' ? pubads.getTargetingKeys() : [];
    if (!keys.length) return;
    const pageTargeting: Record<string, string[]> = {};
    keys.forEach(key => { pageTargeting[key] = pubads.getTargeting(key); });
    fillMissing(imp, 'ext.gpt.pageTargeting', pageTargeting);
  } catch (e) {
    // GPT slot data is omitted when the slot API is not ready.
  }
}

function addImpSignals(imp: ORTBImp, bid: MetronBid) {
  const placementId = paramString(bid, 'placementId');
  fillMissing(imp, 'ext.placementId', placementId);
  fillMissing(imp, 'tagid', placementId);
  fillMissing(imp, 'displaymanager', 'Prebid.js');
  fillMissing(imp, 'displaymanagerver', '$prebid.version$');
  fillMissing(imp, 'ext.adUnitCode', bid.adUnitCode);
  addCounters(imp, bid);
  addGeometry(imp, bid);
  if (bid.mediaTypes?.video) fillMissing(imp, 'ext.autoplay', { muted: isAutoplayEnabled() });
  addGpt(imp, bid);
  const rtd = (bid as MetronBid & { rtd?: object }).rtd;
  if (isPlainObject(rtd)) fillMissing(imp, 'ext.rtd', rtd);
}

const isBidRequestValid: BidderSpec<typeof BIDDER_CODE>['isBidRequestValid'] = (bid) => {
  const mediaTypes = bid.mediaTypes;
  const hasMedia = !!(mediaTypes?.banner || mediaTypes?.video || mediaTypes?.native || mediaTypes?.audio);
  return hasMedia && !!paramString(bid, 'metronId');
};

const buildRequests: BidderSpec<typeof BIDDER_CODE>['buildRequests'] = (validBidRequests, bidderRequest) => {
  return {
    method: 'POST',
    url: ENDPOINT,
    data: converter.toORTB({ bidRequests: validBidRequests, bidderRequest }),
  };
};

const interpretResponse: BidderSpec<typeof BIDDER_CODE>['interpretResponse'] = (serverResponse, request) => {
  const body = serverResponse?.body;
  if (body == null || typeof body !== 'object') return [];
  return (converter.fromORTB({ response: body, request: request.data }) as ExtendedResponse).bids || [];
};

export const spec: BidderSpec<typeof BIDDER_CODE> = {
  code: BIDDER_CODE,
  disclosureURL: 'local://modules/metronBidAdapterDisclosure.json',
  supportedMediaTypes: [BANNER, VIDEO, NATIVE, AUDIO],
  isBidRequestValid,
  buildRequests,
  interpretResponse,
};

registerBidder(spec);
