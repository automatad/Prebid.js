import {
  logError,
  logInfo,
  logMessage
} from '../src/utils.js';

import adapter from '../libraries/analyticsAdapter/AnalyticsAdapter.js';
import adapterManager from '../src/adapterManager.js';
import { config } from '../src/config.js';
import { MODULE_TYPE_ANALYTICS } from '../src/activities/modules.js';
import { ACTIVITY_ACCESS_DEVICE, ACTIVITY_REPORT_ANALYTICS } from '../src/activities/activities.js';
import { activityParams } from '../src/activities/activityParams.js';
import { ACTIVITY_PARAM_ANL_CONFIG } from '../src/activities/params.js';
import { isActivityAllowed } from '../src/activities/rules.js';
import { getStorageManager } from '../src/storageManager.js';
import * as events from '../src/events.js';
import { getExternalVideoEventName } from '../libraries/video/shared/helpers.js';
import {
  AD_LOADED,
  AD_STARTED,
  AD_IMPRESSION,
  AD_TIME,
  AD_SKIPPED,
  AD_ERROR,
  AD_COMPLETE,
  AUCTION_AD_LOAD_ATTEMPT,
  AUCTION_AD_LOAD_QUEUED,
  AUCTION_AD_LOAD_ABORT,
  BID_IMPRESSION,
  BID_ERROR
} from '../libraries/video/constants/events.js';
import { getGlobal } from '../src/prebidGlobal.js';
import { getGlobalVarName } from '../src/buildOptions.js';
import { EVENTS } from '../src/constants.js';
import { allConsent, gdprDataHandler, gppDataHandler, uspDataHandler } from '../src/consentHandler.js';
import { getConsent } from '../libraries/consentManagement/consentUtils.js';

const ADAPTER_CODE = 'automatadAnalytics';
export const GVLID = 1464;
export const storage = getStorageManager({
  gvlid: GVLID,
  moduleType: MODULE_TYPE_ANALYTICS,
  moduleName: ADAPTER_CODE
});
const RETRY_DELAYS = [1500, 3000, 5000, 10000];
const FLUSH_DELAY = 1000;

const HANDLER_ALIASES = {
  bidTimeout: 'bidderTimeoutHandler',
  slotRenderEnded: 'slotRenderEndedGPTHandler',
  slotRequested: 'slotRequestedGPTHandler',
};

const BASE_ADAPTER_EVENTS = [
  EVENTS.AUCTION_INIT,
  EVENTS.BID_RESPONSE,
  EVENTS.BID_REJECTED,
  EVENTS.NO_BID,
  EVENTS.AUCTION_END,
  EVENTS.BID_WON,
  EVENTS.AD_RENDER_SUCCEEDED
];

function configurationForBaseAdapter(configuration) {
  const requested = configuration.includeEvents;
  const includeEvents = Array.isArray(requested)
    ? BASE_ADAPTER_EVENTS.filter((eventName) => requested.includes(eventName))
    : BASE_ADAPTER_EVENTS;
  return Object.assign({}, configuration, { includeEvents });
}

const prettyLog = (level, text, isGroup = false, cb = () => {}) => {
  if (self.isLoggingEnabled === undefined) {
    let loggingFlag = false;
    try {
      if (storage.hasLocalStorage()) {
        loggingFlag = !!storage.getDataFromLocalStorage('__aggLoggingEnabled');
      }
    } catch (e) {}
    if (loggingFlag) {
      self.isLoggingEnabled = true;
    } else {
      const queryParams = new URLSearchParams(new URL(window.location.href).search);
      self.isLoggingEnabled = queryParams.has('aggLoggingEnabled');
    }
  }

  if (self.isLoggingEnabled) {
    if (isGroup) {
      logInfo(`ATD Analytics Adapter: ${level.toUpperCase()}: ${text} --- Group Start ---`);
      try {
        cb();
      } catch (error) {
        logError(`ATD Analytics Adapter: ERROR: ${'Error during cb function in prettyLog'}`);
      }
      logInfo(`ATD Analytics Adapter: ${level.toUpperCase()}: ${text} --- Group End ---`);
    } else {
      logInfo(`ATD Analytics Adapter: ${level.toUpperCase()}: ${text}`);
    }
  }
};

export class MileAnalyticsBridge {
  constructor() {
    this.events = [];
    this.cursor = 0;
    this.flushing = false;
    this.retryCount = 0;
    this.stopped = false;
    this.timeout = null;
    this.config = {};
    this.initCalled = false;
  }

  get busy() { return this.flushing || this.cursor < this.events.length; }
  get idle() { return !this.busy; }

  push(eventType, payload) {
    if (this.stopped) return;
    const handler = this.resolve(eventType);
    if (handler && !this.busy) {
      this.deliver(handler, eventType, payload);
      return;
    }
    this.enqueue(eventType, payload);
  }

  resolve(eventType) {
    if (eventType === 'init') {
      const init = window.atmtdAnalytics?.init;
      return typeof init === 'function' ? init : null;
    }
    const name = HANDLER_ALIASES[eventType] || `${eventType}Handler`;
    const handler = window.atmtdAnalytics?.[name];
    return typeof handler === 'function' ? handler : null;
  }

  /**
   * Called once config is on the bridge, before any event listener is registered.
   * A loaded SDK is initialized immediately. Otherwise init is the first queued event
   * and does not start a flush timer.
   */
  callOrQueueInit() {
    const init = this.resolve('init');
    if (init && this.idle) {
      this.deliver(init, 'init');
      return;
    }
    this.insertInit();
  }

  insertInit() {
    if (this.initCalled || this.cursor > 0) return;
    if (this.events.some(([eventType]) => eventType === 'init')) return;
    this.events.unshift(['init']);
  }

  enqueue(eventType, payload) {
    if (eventType !== 'init') this.insertInit();
    this.events.push([eventType, payload]);
    this.scheduleFlush();
  }

  // Each queued event restarts the quiet period. The queue flushes once, 1s after the last event.
  scheduleFlush() {
    if (this.flushing || this.stopped) return;
    this.clearTimer();
    this.timeout = setTimeout(() => this.flush(), FLUSH_DELAY);
  }

  clearTimer() {
    if (this.timeout != null) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }
  }

  flush() {
    if (this.stopped || this.flushing) return;
    this.clearTimer();
    this.flushing = true;
    try {
      while (this.cursor < this.events.length) {
        const [eventType, payload] = this.events[this.cursor];
        const handler = this.resolve(eventType);
        if (!handler) {
          this.scheduleRetry();
          return;
        }
        this.deliver(handler, eventType, payload);
        this.cursor += 1;
      }
      this.retryCount = 0;
      this.events.splice(0, this.cursor);
      this.cursor = 0;
    } finally {
      this.flushing = false;
    }
    if (!this.stopped && this.timeout == null && this.cursor < this.events.length) {
      this.scheduleFlush();
    }
  }

  deliver(handler, eventType, payload) {
    if (eventType === 'init') this.initCalled = true;
    try {
      handler(payload);
    } catch (error) {
      prettyLog('error', `Unhandled Error while processing ${eventType} at index ${this.cursor}. Skipping this event.`, true, () => {
        logError('The error is ', error);
      });
    }
  }

  scheduleRetry() {
    this.clearTimer();
    if (this.retryCount >= RETRY_DELAYS.length) {
      this.stopped = true;
      logError('ATD Analytics Adapter: SDK has not loaded. Processing stopped; new events will not be queued.');
      return;
    }
    const delay = RETRY_DELAYS[this.retryCount];
    this.retryCount += 1;
    this.timeout = setTimeout(() => this.flush(), delay);
  }

  reset() {
    this.clearTimer();
    this.events = [];
    this.cursor = 0;
    this.flushing = false;
    this.retryCount = 0;
    this.stopped = false;
    this.config = {};
    this.initCalled = false;
  }
}

export const mileAnalyticsBridge = new MileAnalyticsBridge();

function purposeFlag(gdpr, purposeNo) {
  if (!gdpr) return undefined;
  try {
    return getConsent(gdpr, 'purpose', purposeNo, GVLID).purpose;
  } catch (e) {
    return undefined;
  }
}

function analyticsActivityParams(configuration) {
  return activityParams(MODULE_TYPE_ANALYTICS, ADAPTER_CODE, configuration
    ? { [ACTIVITY_PARAM_ANL_CONFIG]: configuration }
    : undefined);
}

function refreshBridgeConfig(configuration) {
  const options = configuration?.options || {};
  const key = options.key === 'gpid' ? 'gpid' : 'adunitcode';
  const gdpr = gdprDataHandler.getConsentData();
  const params = analyticsActivityParams(configuration);
  Object.assign(mileAnalyticsBridge.config, {
    key,
    prebid: {
      version: getGlobal().version,
      globalName: getGlobalVarName(),
      global: getGlobal(),
    },
    storage: {
      deviceAccess: config.getConfig('deviceAccess'),
      accessDevice: isActivityAllowed(ACTIVITY_ACCESS_DEVICE, params),
    },
    consent: {
      reportAnalytics: isActivityAllowed(ACTIVITY_REPORT_ANALYTICS, params),
      gdpr,
      usp: uspDataHandler.getConsentData(),
      gpp: gppDataHandler.getConsentData(),
      purpose1: purposeFlag(gdpr, 1),
      purpose7: purposeFlag(gdpr, 7),
    },
  });
  window.mileAnalyticsBridge = { config: mileAnalyticsBridge.config };
}

let adapterEnabled = false;
let lastAnalyticsConfig = null;

allConsent.onChange(() => {
  if (adapterEnabled) {
    refreshBridgeConfig(lastAnalyticsConfig);
  }
});

const VIDEO_EVENTS = [
  AUCTION_AD_LOAD_ATTEMPT,
  AUCTION_AD_LOAD_QUEUED,
  AUCTION_AD_LOAD_ABORT,
  BID_IMPRESSION,
  BID_ERROR,
  AD_LOADED,
  AD_STARTED,
  AD_IMPRESSION,
  AD_SKIPPED,
  AD_ERROR,
  AD_COMPLETE
].map(getExternalVideoEventName);

const AD_TIME_EVENT = getExternalVideoEventName(AD_TIME);
const AD_QUARTILE_EVENT = 'videoAdQuartile';
const QUARTILES = [
  { name: 'firstQuartile', threshold: 0.25 },
  { name: 'midpoint', threshold: 0.5 },
  { name: 'thirdQuartile', threshold: 0.75 }
];
var registeredVideoHandlers = [];
var quartileStateByAd = new Map();

const getAdKey = (args) => {
  return (args && (args.adId || args.vastAdId || args.adTagUrl)) || 'default';
};

const resetQuartileState = (args) => {
  if (args) {
    quartileStateByAd.delete(getAdKey(args));
  } else {
    quartileStateByAd.clear();
  }
};

const sampleAdTimeToQuartile = (args) => {
  const time = args && args.time;
  const duration = args && args.duration;
  if (!(duration > 0) || !(time >= 0)) {
    return null;
  }

  const progress = time / duration;
  const adKey = getAdKey(args);
  let fired = quartileStateByAd.get(adKey);
  if (!fired) {
    fired = new Set();
    quartileStateByAd.set(adKey, fired);
  }

  for (let i = 0; i < QUARTILES.length; i++) {
    const { name, threshold } = QUARTILES[i];
    if (progress >= threshold && !fired.has(name)) {
      fired.add(name);
      return Object.assign({}, args, {
        quartile: name,
        progress,
        type: AD_QUARTILE_EVENT
      });
    }
  }
  return null;
};

const shouldTrackQuartiles = (includeEvents, excludeEvents = []) => {
  if (excludeEvents.includes(AD_QUARTILE_EVENT) || excludeEvents.includes(AD_TIME_EVENT)) {
    return false;
  }
  return includeEvents == null ||
    includeEvents.includes(AD_QUARTILE_EVENT) ||
    includeEvents.includes(AD_TIME_EVENT);
};

const removeVideoHandlers = () => {
  registeredVideoHandlers.forEach(([eventType, handler]) => events.off(eventType, handler));
  registeredVideoHandlers = [];
  resetQuartileState();
};

const addVideoHandlers = (configuration = {}) => {
  self.removeVideoHandlers();
  const { includeEvents, excludeEvents = [] } = configuration;
  const trackedVideoEvents = VIDEO_EVENTS
    .filter((ev) => includeEvents == null || includeEvents.includes(ev))
    .filter((ev) => !excludeEvents.includes(ev));
  const videoEventSet = new Set(trackedVideoEvents);

  events.getEvents().forEach((event) => {
    if (event && videoEventSet.has(event.eventType)) {
      atmtdAdapter.track({ eventType: event.eventType, args: event.args });
    }
  });

  trackedVideoEvents.forEach((eventType) => {
    if (events.has(eventType)) {
      const handler = (args) => atmtdAdapter.track({ eventType, args });
      events.on(eventType, handler);
      registeredVideoHandlers.push([eventType, handler]);
    } else {
      self.prettyLog('warn', `Video event ${eventType} is not registered, skipping listener. Is the video module included?`);
    }
  });

  if (shouldTrackQuartiles(includeEvents, excludeEvents)) {
    if (events.has(AD_TIME_EVENT)) {
      const adTimeHandler = (args) => {
        const quartileArgs = sampleAdTimeToQuartile(args);
        if (quartileArgs) {
          atmtdAdapter.track({ eventType: AD_QUARTILE_EVENT, args: quartileArgs });
        }
      };
      events.on(AD_TIME_EVENT, adTimeHandler);
      registeredVideoHandlers.push([AD_TIME_EVENT, adTimeHandler]);
    } else {
      self.prettyLog('warn', `Video event ${AD_TIME_EVENT} is not registered, skipping quartile sampling. Is the video module included?`);
    }
  }
};

const addGPTHandlers = () => {
  const googletag = window.googletag || {};
  googletag.cmd = googletag.cmd || [];
  googletag.cmd.push(() => {
    const pubads = typeof googletag.pubads === 'function' ? googletag.pubads() : null;
    if (!pubads || typeof pubads.addEventListener !== 'function') return;
    pubads.addEventListener('slotRenderEnded', (event) => {
      mileAnalyticsBridge.push('slotRenderEnded', event);
    });
    pubads.addEventListener('impressionViewable', (event) => {
      mileAnalyticsBridge.push('impressionViewable', event);
    });
    pubads.addEventListener('slotRequested', (event) => {
      mileAnalyticsBridge.push('slotRequested', event);
    });
  });
};

const baseAdapter = adapter({ analyticsType: 'bundle' });
const atmtdAdapter = Object.assign({}, baseAdapter, {
  track({ eventType, args }) {
    if (eventType === getExternalVideoEventName(AD_STARTED) ||
      eventType === getExternalVideoEventName(AD_SKIPPED) ||
      eventType === getExternalVideoEventName(AD_ERROR) ||
      eventType === getExternalVideoEventName(AD_COMPLETE)) {
      resetQuartileState(args);
    }
    mileAnalyticsBridge.push(eventType, args);
  }
});

atmtdAdapter.originEnableAnalytics = atmtdAdapter.enableAnalytics;

function enableAnalyticsWrapper(configuration) {
  if (!configuration || typeof configuration !== 'object') {
    logError('A valid configuration must be passed to the Atmtd Analytics Adapter.');
    return;
  }

  lastAnalyticsConfig = configuration;
  adapterEnabled = true;
  refreshBridgeConfig(configuration);
  mileAnalyticsBridge.callOrQueueInit();
  self.addGPTHandlers();
  self.addVideoHandlers(configuration);
  logMessage('Automatad Analytics Adapter enabled with sdk config', mileAnalyticsBridge.config);
  atmtdAdapter.originEnableAnalytics.call(this, configurationForBaseAdapter(configuration));
}

atmtdAdapter.enableAnalytics = enableAnalyticsWrapper;

atmtdAdapter.disableAnalytics = function () {
  adapterEnabled = false;
  lastAnalyticsConfig = null;
  self.removeVideoHandlers();
  baseAdapter.disableAnalytics.apply(this, arguments);
  this.enableAnalytics = enableAnalyticsWrapper;
};

adapterManager.registerAnalyticsAdapter({
  adapter: atmtdAdapter,
  code: ADAPTER_CODE,
  gvlid: GVLID
});

export var self = {
  addGPTHandlers,
  addVideoHandlers,
  removeVideoHandlers,
  prettyLog,
  sampleAdTimeToQuartile,
  resetQuartileState,
  isLoggingEnabled: undefined,
  mileAnalyticsBridge
};

export default atmtdAdapter;
