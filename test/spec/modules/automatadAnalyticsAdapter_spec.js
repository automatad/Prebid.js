import * as events from 'src/events';
import * as utils from 'src/utils.js';

import spec, {
  self as exports,
  mileAnalyticsBridge,
  GVLID
} from 'modules/automatadAnalyticsAdapter.js';

import adapterManager from 'src/adapterManager.js';
import { EVENTS } from 'src/constants.js';
import { config } from 'src/config.js';
import { expect } from 'chai';
import { getGlobal } from 'src/prebidGlobal.js';
import { getGlobalVarName } from 'src/buildOptions.js';
import { gdprDataHandler, gppDataHandler, uspDataHandler } from 'src/consentHandler.js';

const obj = {
  init: () => {},
  auctionInitHandler: (args) => {},
  auctionEndHandler: (args) => {},
  bidResponseHandler: (args) => {},
  bidderDoneHandler: (args) => {},
  bidWonHandler: (args) => {},
  noBidHandler: (args) => {},
  auctionDebugHandler: (args) => {},
  bidderTimeoutHandler: (args) => {},
  bidRequestedHandler: (args) => {},
  bidRejectedHandler: (args) => {},
  adRenderSucceededHandler: (args) => {},
  slotRequestedGPTHandler: (args) => {},
  slotRenderEndedGPTHandler: (args) => {},
  impressionViewableHandler: (args) => {},
  videoAuctionAdLoadAttemptHandler: (args) => {},
  videoAuctionAdLoadQueuedHandler: (args) => {},
  videoAuctionAdLoadAbortHandler: (args) => {},
  videoBidImpressionHandler: (args) => {},
  videoBidErrorHandler: (args) => {},
  videoAdLoadedHandler: (args) => {},
  videoAdStartedHandler: (args) => {},
  videoAdImpressionHandler: (args) => {},
  videoAdSkippedHandler: (args) => {},
  videoAdErrorHandler: (args) => {},
  videoAdCompleteHandler: (args) => {},
  videoAdQuartileHandler: (args) => {}
};

const VIDEO_EVENTS = [
  ['videoAuctionAdLoadAttempt', 'videoAuctionAdLoadAttemptHandler'],
  ['videoAuctionAdLoadQueued', 'videoAuctionAdLoadQueuedHandler'],
  ['videoAuctionAdLoadAbort', 'videoAuctionAdLoadAbortHandler'],
  ['videoBidImpression', 'videoBidImpressionHandler'],
  ['videoBidError', 'videoBidErrorHandler'],
  ['videoAdLoaded', 'videoAdLoadedHandler'],
  ['videoAdStarted', 'videoAdStartedHandler'],
  ['videoAdImpression', 'videoAdImpressionHandler'],
  ['videoAdSkipped', 'videoAdSkippedHandler'],
  ['videoAdError', 'videoAdErrorHandler'],
  ['videoAdComplete', 'videoAdCompleteHandler']
];

const {
  AUCTION_DEBUG,
  BID_REQUESTED,
  BID_REJECTED,
  AUCTION_INIT,
  AUCTION_END,
  BIDDER_DONE,
  BID_RESPONSE,
  BID_TIMEOUT,
  BID_WON,
  NO_BID,
  AD_RENDER_SUCCEEDED
} = EVENTS;

const CONFIG = {
  provider: 'automatadAnalytics',
  options: {}
};

const CONFIG_WITH_DEBUG = {
  provider: 'automatadAnalytics',
  options: {},
  includeEvents: [AUCTION_INIT, BID_RESPONSE, BID_REJECTED, NO_BID, AUCTION_END, BID_WON, AD_RENDER_SUCCEEDED]
};

const CONFIG_WITH_VIDEO = {
  ...CONFIG_WITH_DEBUG,
  includeEvents: [
    ...CONFIG_WITH_DEBUG.includeEvents,
    ...VIDEO_EVENTS.map(([eventType]) => eventType),
    'videoAdQuartile',
    'videoAdTime'
  ]
};

function installSdk(handlers = obj) {
  global.window.atmtdAnalytics = { ...handlers };
  Object.keys(global.window.atmtdAnalytics).forEach((fn) => sinon.spy(global.window.atmtdAnalytics, fn));
}

describe('Automatad Analytics Adapter', () => {
  var sandbox, clock;

  function resetAdapter() {
    mileAnalyticsBridge.reset();
    spec.disableAnalytics();
    global.window.atmtdAnalytics = undefined;
    global.window.mileAnalyticsBridge = undefined;
    exports.resetQuartileState();
    exports.isLoggingEnabled = undefined;
  }

  describe('Adapter Setup Configuration', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logError');
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('Should log error if nothing is passed as the param in the enable analytics call', () => {
      spec.enableAnalytics();

      expect(utils.logError.called).to.equal(true);
    });

    it('Should log error if object type is not passed as the param in the enable analytics call', () => {
      spec.enableAnalytics('hello world');

      expect(utils.logError.called).to.equal(true);
    });

    it('Should successfully configure the adapter when options is omitted', () => {
      spec.enableAnalytics({
        provider: 'automatadAnalytics'
      });
      expect(utils.logError.called).to.equal(false);
      expect(utils.logMessage.called).to.equal(true);
      expect(window.mileAnalyticsBridge.config.key).to.equal('adunitcode');
    });

    it('Should successfully configure the adapter', () => {
      sandbox.stub(exports, 'addGPTHandlers').callsFake(() => {});
      sandbox.stub(exports, 'addVideoHandlers').callsFake(() => {});
      spec.enableAnalytics(CONFIG);
      expect(utils.logError.called).to.equal(false);
      expect(exports.addGPTHandlers.called).to.equal(true);
      expect(exports.addVideoHandlers.called).to.equal(true);
      expect(utils.logMessage.called).to.equal(true);
    });

    it('declares GVL id 1464', () => {
      expect(GVLID).to.equal(1464);
      expect(adapterManager.getAnalyticsAdapter('automatadAnalytics').gvlid).to.equal(1464);
    });
  });

  describe('window.mileAnalyticsBridge.config', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      sandbox.stub(gdprDataHandler, 'getConsentData').returns({ gdprApplies: false });
      sandbox.stub(uspDataHandler, 'getConsentData').returns('1YNN');
      sandbox.stub(gppDataHandler, 'getConsentData').returns({ gppString: 'gpp' });
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('publishes version, global name, storage, consent, and default key', () => {
      spec.enableAnalytics(CONFIG);
      const published = window.mileAnalyticsBridge.config;
      expect(published).to.equal(mileAnalyticsBridge.config);
      expect(published.key).to.equal('adunitcode');
      expect(published.prebid.version).to.equal(getGlobal().version);
      expect(published.prebid.globalName).to.equal(getGlobalVarName());
      expect(published.prebid.global).to.equal(getGlobal());
      expect(published.storage).to.have.property('deviceAccess');
      expect(published.storage).to.have.property('accessDevice');
      expect(published.consent.reportAnalytics).to.be.a('boolean');
      expect(published.consent.gdpr).to.deep.equal({ gdprApplies: false });
      expect(published.consent.usp).to.equal('1YNN');
      expect(published.consent.gpp).to.deep.equal({ gppString: 'gpp' });
      expect(published.consent).to.have.property('purpose1');
      expect(published.consent).to.have.property('purpose7');
    });

    it('stores key gpid when that option is passed', () => {
      spec.enableAnalytics({
        provider: 'automatadAnalytics',
        options: { key: 'gpid' }
      });
      expect(window.mileAnalyticsBridge.config.key).to.equal('gpid');
    });

    it('stores key adunitcode for any other option value', () => {
      spec.enableAnalytics({
        provider: 'automatadAnalytics',
        options: { key: 'other' }
      });
      expect(window.mileAnalyticsBridge.config.key).to.equal('adunitcode');
    });
  });

  describe('Behaviour of the adapter when the sdk has loaded', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      installSdk();
      spec.enableAnalytics(CONFIG_WITH_DEBUG);
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('Should call the auctionInitHandler when the auction init event is fired', () => {
      events.emit(AUCTION_INIT, { type: AUCTION_INIT });
      expect(global.window.atmtdAnalytics.auctionInitHandler.called).to.equal(true);
    });

    it('Should call the bidRejected when the bidRejected event is fired', () => {
      events.emit(BID_REJECTED, { type: BID_REJECTED });
      expect(global.window.atmtdAnalytics.bidRejectedHandler.called).to.equal(true);
    });

    it('Should call the bidResponseHandler when the bidResponse event is fired', () => {
      events.emit(BID_RESPONSE, { type: BID_RESPONSE });
      expect(global.window.atmtdAnalytics.bidResponseHandler.called).to.equal(true);
    });

    it('Should call the bidWonHandler when the bidWon event is fired', () => {
      events.emit(BID_WON, { type: BID_WON });
      expect(global.window.atmtdAnalytics.bidWonHandler.called).to.equal(true);
    });

    it('Should call the noBidHandler when the noBid event is fired', () => {
      events.emit(NO_BID, { type: NO_BID });
      expect(global.window.atmtdAnalytics.noBidHandler.called).to.equal(true);
    });

    it('Should call the auctionEndHandler when the auctionEnd event is fired', () => {
      events.emit(AUCTION_END, { type: AUCTION_END });
      expect(global.window.atmtdAnalytics.auctionEndHandler.calledOnce).to.equal(true);
    });

    it('Should call the adRenderSucceededHandler when the adRenderSucceeded event is fired', () => {
      events.emit(AD_RENDER_SUCCEEDED, { type: AD_RENDER_SUCCEEDED });
      expect(global.window.atmtdAnalytics.adRenderSucceededHandler.called).to.equal(true);
    });

    it('does not forward base-adapter events outside the allowlist', () => {
      events.emit(BID_REQUESTED, { type: BID_REQUESTED });
      events.emit(BIDDER_DONE, { type: BIDDER_DONE });
      events.emit(BID_TIMEOUT, { type: BID_TIMEOUT });
      events.emit(AUCTION_DEBUG, { type: AUCTION_DEBUG });
      expect(global.window.atmtdAnalytics.bidRequestedHandler.called).to.equal(false);
      expect(global.window.atmtdAnalytics.bidderDoneHandler.called).to.equal(false);
      expect(global.window.atmtdAnalytics.bidderTimeoutHandler.called).to.equal(false);
      expect(global.window.atmtdAnalytics.auctionDebugHandler.called).to.equal(false);
      expect(mileAnalyticsBridge.events).to.have.lengthOf(0);
    });

    it('keeps only the allowlist when includeEvents names other base events', () => {
      spec.disableAnalytics();
      mileAnalyticsBridge.reset();
      spec.enableAnalytics({
        provider: 'automatadAnalytics',
        includeEvents: [BID_REQUESTED, AUCTION_INIT, NO_BID]
      });
      events.emit(BID_REQUESTED, { type: BID_REQUESTED });
      events.emit(NO_BID, { type: NO_BID });
      events.emit(AUCTION_INIT, { type: AUCTION_INIT });
      expect(global.window.atmtdAnalytics.bidRequestedHandler.called).to.equal(false);
      expect(global.window.atmtdAnalytics.noBidHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.auctionInitHandler.calledOnce).to.equal(true);
    });

    VIDEO_EVENTS.forEach(([eventType, handler]) => {
      it(`Should call the ${handler} when the ${eventType} event is tracked`, () => {
        spec.track({ eventType, args: { type: eventType } });
        expect(global.window.atmtdAnalytics[handler].called).to.equal(true);
      });
    });

    it('calls init and leaves the queue empty when the SDK is already loaded', () => {
      expect(global.window.atmtdAnalytics.init.calledOnce).to.equal(true);
      expect(mileAnalyticsBridge.initCalled).to.equal(true);
      expect(mileAnalyticsBridge.events).to.have.lengthOf(0);
      expect(mileAnalyticsBridge.timeout).to.equal(null);
    });

    it('is idle when the SDK handles events immediately', () => {
      spec.track({ eventType: BID_RESPONSE, args: { type: BID_RESPONSE } });
      expect(mileAnalyticsBridge.idle).to.equal(true);
      expect(mileAnalyticsBridge.busy).to.equal(false);
      expect(mileAnalyticsBridge.events).to.have.lengthOf(0);
    });
  });

  describe('Behaviour of the adapter when the SDK has not loaded', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      global.window.atmtdAnalytics = undefined;
      spec.enableAnalytics(CONFIG_WITH_DEBUG);
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    function expectQueued(eventType) {
      expect(mileAnalyticsBridge.events).to.be.an('array').to.have.lengthOf(2);
      expect(mileAnalyticsBridge.events[0]).to.deep.equal(['init']);
      expect(mileAnalyticsBridge.events[1]).to.have.lengthOf(2);
      expect(mileAnalyticsBridge.events[1][0]).to.equal(eventType);
      expect(mileAnalyticsBridge.events[1][1].type).to.equal(eventType);
      expect(mileAnalyticsBridge.busy).to.equal(true);
      expect(mileAnalyticsBridge.idle).to.equal(false);
    }

    it('queues init first and does not start a flush timer', () => {
      expect(mileAnalyticsBridge.events).to.deep.equal([['init']]);
      expect(mileAnalyticsBridge.timeout).to.equal(null);
      expect(mileAnalyticsBridge.initCalled).to.equal(false);
    });

    it('Should queue when the auctionInit event is fired', () => {
      events.emit(AUCTION_INIT, { type: AUCTION_INIT });
      expectQueued(AUCTION_INIT);
    });

    it('Should queue when the bidResponse event is fired', () => {
      events.emit(BID_RESPONSE, { type: BID_RESPONSE });
      expectQueued(BID_RESPONSE);
    });

    it('Should queue when the bidRejected event is fired', () => {
      events.emit(BID_REJECTED, { type: BID_REJECTED });
      expectQueued(BID_REJECTED);
    });

    it('Should queue when the bidWon event is fired', () => {
      events.emit(BID_WON, { type: BID_WON });
      expectQueued(BID_WON);
    });

    it('Should queue when the noBid event is fired', () => {
      events.emit(NO_BID, { type: NO_BID });
      expectQueued(NO_BID);
    });

    it('Should queue when the auctionEnd event is fired', () => {
      events.emit(AUCTION_END, { type: AUCTION_END });
      expectQueued(AUCTION_END);
    });

    it('Should queue when the adRenderSucceeded event is fired', () => {
      events.emit(AD_RENDER_SUCCEEDED, { type: AD_RENDER_SUCCEEDED });
      expectQueued(AD_RENDER_SUCCEEDED);
    });

    it('does not queue base-adapter events outside the allowlist', () => {
      events.emit(BID_REQUESTED, { type: BID_REQUESTED });
      events.emit(BIDDER_DONE, { type: BIDDER_DONE });
      events.emit(BID_TIMEOUT, { type: BID_TIMEOUT });
      events.emit(AUCTION_DEBUG, { type: AUCTION_DEBUG });
      expect(mileAnalyticsBridge.events).to.deep.equal([['init']]);
      expect(mileAnalyticsBridge.timeout).to.equal(null);
    });

    it('queues only the allowlist when includeEvents is omitted', () => {
      spec.disableAnalytics();
      mileAnalyticsBridge.reset();
      spec.enableAnalytics(CONFIG);
      events.emit(BID_REQUESTED, { type: BID_REQUESTED });
      events.emit(AUCTION_END, { type: AUCTION_END });
      expect(mileAnalyticsBridge.events.map((entry) => entry[0])).to.deep.equal(['init', AUCTION_END]);
    });

    VIDEO_EVENTS.forEach(([eventType]) => {
      it(`Should queue when the ${eventType} event is tracked`, () => {
        spec.track({ eventType, args: { type: eventType } });
        expectQueued(eventType);
      });
    });
  });

  describe('Behaviour of the adapter when the SDK has loaded midway', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      sandbox.stub(config, 'getConfig').callThrough();
      config.getConfig.withArgs('bidderTimeout').returns(0);
      clock = sandbox.useFakeTimers({ shouldClearNativeTimers: true });
      global.window.atmtdAnalytics = undefined;
      spec.enableAnalytics(CONFIG_WITH_DEBUG);
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('Should queue after SDK load while a flush is still pending', () => {
      events.emit(BID_RESPONSE, { type: BID_RESPONSE });
      expect(mileAnalyticsBridge.events.map((entry) => entry[0])).to.deep.equal(['init', BID_RESPONSE]);
      expect(mileAnalyticsBridge.busy).to.equal(true);
      installSdk();
      events.emit(BID_RESPONSE, { type: BID_RESPONSE });
      expect(mileAnalyticsBridge.events).to.have.lengthOf(3);
      expect(mileAnalyticsBridge.busy).to.equal(true);
    });

    it('calls queued init before the auction handler', () => {
      events.emit(AUCTION_INIT, { type: AUCTION_INIT });
      const order = [];
      global.window.atmtdAnalytics = {
        init: () => order.push('init'),
        auctionInitHandler: () => order.push('auction')
      };
      mileAnalyticsBridge.flush();
      expect(order).to.deep.equal(['init', 'auction']);
      expect(mileAnalyticsBridge.idle).to.equal(true);
    });

    it('Should deliver the queued events once the flush timer fires, then call handlers directly', () => {
      events.emit(AUCTION_INIT, { type: AUCTION_INIT });
      installSdk();
      expect(global.window.atmtdAnalytics.auctionInitHandler.callCount).to.equal(0);
      clock.tick(2000);
      expect(mileAnalyticsBridge.idle).to.equal(true);
      events.emit(BID_REJECTED, { type: BID_REJECTED });
      expect(mileAnalyticsBridge.events).to.have.lengthOf(0);
      events.emit(BID_RESPONSE, { type: BID_RESPONSE });
      expect(global.window.atmtdAnalytics.auctionInitHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.bidRejectedHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.bidResponseHandler.calledOnce).to.equal(true);
    });
  });

  describe('Flush retries when the SDK has not loaded', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      sandbox.stub(config, 'getConfig').callThrough();
      config.getConfig.withArgs('bidderTimeout').returns(0);
      clock = sandbox.useFakeTimers({ shouldClearNativeTimers: true });
      global.window.atmtdAnalytics = undefined;
      spec.enableAnalytics(CONFIG);
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('retries missing handlers on 1500, 3000, 5000, then 10000, then stops', () => {
      spec.track({ eventType: AUCTION_INIT, args: { type: AUCTION_INIT } });
      expect(mileAnalyticsBridge.retryCount).to.equal(0);
      clock.tick(1000);
      expect(mileAnalyticsBridge.retryCount).to.equal(1);
      clock.tick(1500);
      expect(mileAnalyticsBridge.retryCount).to.equal(2);
      clock.tick(3000);
      expect(mileAnalyticsBridge.retryCount).to.equal(3);
      clock.tick(5000);
      expect(mileAnalyticsBridge.retryCount).to.equal(4);
      clock.tick(10000);
      expect(mileAnalyticsBridge.stopped).to.equal(true);
      expect(utils.logError.called).to.equal(true);
      expect(mileAnalyticsBridge.cursor).to.equal(0);
      expect(mileAnalyticsBridge.events.map((entry) => entry[0])).to.deep.equal(['init', AUCTION_INIT]);

      spec.track({ eventType: BID_RESPONSE, args: { type: BID_RESPONSE } });
      expect(mileAnalyticsBridge.events.map((entry) => entry[0])).to.deep.equal(['init', AUCTION_INIT]);
    });

    it('flushes once, 1s after the last queued event', () => {
      spec.track({ eventType: AUCTION_INIT, args: { type: AUCTION_INIT } });
      clock.tick(999);
      expect(mileAnalyticsBridge.retryCount).to.equal(0);
      spec.track({ eventType: BID_RESPONSE, args: { type: BID_RESPONSE } });
      clock.tick(999);
      expect(mileAnalyticsBridge.retryCount).to.equal(0);
      clock.tick(1);
      expect(mileAnalyticsBridge.retryCount).to.equal(1);
      expect(mileAnalyticsBridge.events.map((entry) => entry[0])).to.deep.equal(['init', AUCTION_INIT, BID_RESPONSE]);
    });
  });

  describe('Flush when the SDK has loaded', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      clock = sandbox.useFakeTimers({ shouldClearNativeTimers: true });
      spec.enableAnalytics(CONFIG);
      installSdk();
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('delivers queued events including aliases and auctionEnd', () => {
      global.window.atmtdAnalytics = undefined;
      mileAnalyticsBridge.enqueue(AUCTION_INIT, { type: AUCTION_INIT });
      mileAnalyticsBridge.enqueue(BID_RESPONSE, { type: BID_RESPONSE });
      mileAnalyticsBridge.enqueue(BID_TIMEOUT, { type: BID_TIMEOUT });
      mileAnalyticsBridge.enqueue('slotRenderEnded', { type: 'slotRenderEnded' });
      mileAnalyticsBridge.enqueue('slotRequested', { type: 'slotRequested' });
      mileAnalyticsBridge.enqueue('impressionViewable', { type: 'impressionViewable' });
      mileAnalyticsBridge.enqueue(AUCTION_END, { type: AUCTION_END });
      VIDEO_EVENTS.forEach(([eventType]) => {
        mileAnalyticsBridge.enqueue(eventType, { type: eventType });
      });
      installSdk();
      mileAnalyticsBridge.flush();
      expect(mileAnalyticsBridge.idle).to.equal(true);
      expect(mileAnalyticsBridge.retryCount).to.equal(0);
      expect(global.window.atmtdAnalytics.auctionInitHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.bidResponseHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.bidderTimeoutHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.slotRenderEndedGPTHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.slotRequestedGPTHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.impressionViewableHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.auctionEndHandler.calledOnce).to.equal(true);
      VIDEO_EVENTS.forEach(([, handler]) => {
        expect(global.window.atmtdAnalytics[handler].calledOnce).to.equal(true);
      });
    });

    it('continues after a handler throws', () => {
      global.window.atmtdAnalytics.auctionInitHandler = sinon.stub().throws(new Error('boom'));
      mileAnalyticsBridge.enqueue(AUCTION_INIT, { type: AUCTION_INIT });
      mileAnalyticsBridge.enqueue(BID_RESPONSE, { type: BID_RESPONSE });
      mileAnalyticsBridge.flush();
      expect(global.window.atmtdAnalytics.bidResponseHandler.calledOnce).to.equal(true);
      expect(mileAnalyticsBridge.idle).to.equal(true);
    });
  });

  describe('slotRequested GPT listener', () => {
    let listeners;

    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      listeners = {};
      global.window.googletag = {
        cmd: { push: (fn) => fn() },
        pubads: () => ({
          addEventListener: (name, cb) => { listeners[name] = cb; }
        })
      };
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
      global.window.googletag = undefined;
    });

    it('calls slotRequestedGPTHandler when the SDK is present', () => {
      installSdk();
      spec.enableAnalytics(CONFIG);
      listeners.slotRequested({ type: 'slotRequested' });
      expect(global.window.atmtdAnalytics.slotRequestedGPTHandler.calledOnce).to.equal(true);
      expect(mileAnalyticsBridge.events).to.have.lengthOf(0);
    });

    it('queues slotRequested when the SDK is not present', () => {
      global.window.atmtdAnalytics = undefined;
      spec.enableAnalytics(CONFIG);
      listeners.slotRequested({ type: 'slotRequested' });
      expect(mileAnalyticsBridge.events.map((entry) => entry[0])).to.deep.equal(['init', 'slotRequested']);
    });
  });

  describe('Behaviour of the adapter when a video handler is not implemented but the SDK is loaded', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      global.window.atmtdAnalytics = {
        init: () => {},
        auctionInitHandler: (args) => {},
        bidResponseHandler: (args) => {}
      };
      spec.enableAnalytics(CONFIG_WITH_DEBUG);
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    VIDEO_EVENTS.forEach(([eventType]) => {
      it(`Should queue the ${eventType} event when its handler is not implemented`, () => {
        spec.track({ eventType, args: { type: eventType } });
        expect(mileAnalyticsBridge.events).to.have.lengthOf(1);
        expect(mileAnalyticsBridge.events[0][0]).to.equal(eventType);
      });
    });
  });

  describe('Behaviour of the adapter when video events are emitted on the event bus', () => {
    let videoObj;
    beforeEach(() => {
      events.addEvents(VIDEO_EVENTS.map(([eventType]) => eventType));
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      videoObj = {};
      VIDEO_EVENTS.forEach(([, handler]) => { videoObj[handler] = (args) => {}; });
      videoObj.init = () => {};
      installSdk(videoObj);
      spec.enableAnalytics(CONFIG_WITH_VIDEO);
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    VIDEO_EVENTS.forEach(([eventType, handler]) => {
      it(`Should call the ${handler} when the ${eventType} event is emitted`, () => {
        events.emit(eventType, { type: eventType });
        expect(global.window.atmtdAnalytics[handler].calledOnce).to.equal(true);
      });
    });

    it('Should remove the video event listeners on disableAnalytics', () => {
      spec.disableAnalytics();
      events.emit('videoAdStarted', { type: 'videoAdStarted' });
      expect(global.window.atmtdAnalytics.videoAdStartedHandler.called).to.equal(false);
    });
  });

  describe('Behaviour of the adapter when video events fire before enableAnalytics', () => {
    let videoObj;
    before(() => {
      events.addEvents(VIDEO_EVENTS.map(([eventType]) => eventType));
    });
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      videoObj = {};
      VIDEO_EVENTS.forEach(([, handler]) => { videoObj[handler] = sandbox.spy(); });
      videoObj.init = sandbox.spy();
      global.window.atmtdAnalytics = videoObj;
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('Should replay matching video event history when adding video handlers', () => {
      const pastEvents = VIDEO_EVENTS.map(([eventType], index) => ({
        eventType,
        args: { type: eventType, id: index },
        sequence: index
      }));
      sandbox.stub(events, 'getEvents').returns([
        { eventType: AUCTION_INIT, args: { type: AUCTION_INIT }, sequence: 0 },
        ...pastEvents
      ]);

      spec.enableAnalytics(CONFIG_WITH_VIDEO);

      expect(global.window.atmtdAnalytics.init.calledBefore(
        global.window.atmtdAnalytics[VIDEO_EVENTS[0][1]]
      )).to.equal(true);
      VIDEO_EVENTS.forEach(([eventType, handler]) => {
        expect(global.window.atmtdAnalytics[handler].calledOnce).to.equal(true);
        expect(global.window.atmtdAnalytics[handler].firstCall.args[0].type).to.equal(eventType);
      });
    });
  });

  describe('Behaviour of the adapter when includeEvents or excludeEvents filter video events', () => {
    let videoObj;
    before(() => {
      events.addEvents([...VIDEO_EVENTS.map(([eventType]) => eventType), 'videoAdTime']);
    });
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      videoObj = {};
      VIDEO_EVENTS.forEach(([, handler]) => { videoObj[handler] = sandbox.spy(); });
      videoObj.videoAdQuartileHandler = sandbox.spy();
      videoObj.init = sandbox.spy();
      global.window.atmtdAnalytics = videoObj;
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('Should not register excluded video events', () => {
      spec.enableAnalytics({
        ...CONFIG_WITH_VIDEO,
        excludeEvents: ['videoAdError']
      });

      events.emit('videoAdError', { type: 'videoAdError' });
      events.emit('videoAdStarted', { type: 'videoAdStarted' });

      expect(global.window.atmtdAnalytics.videoAdErrorHandler.called).to.equal(false);
      expect(global.window.atmtdAnalytics.videoAdStartedHandler.calledOnce).to.equal(true);
    });

    it('Should only register video events present in includeEvents', () => {
      spec.enableAnalytics({
        provider: 'automatadAnalytics',
        options: {},
        includeEvents: ['videoAdImpression', AUCTION_INIT]
      });

      events.emit('videoAdImpression', { type: 'videoAdImpression' });
      events.emit('videoAdError', { type: 'videoAdError' });
      events.emit('videoAdStarted', { type: 'videoAdStarted' });

      expect(global.window.atmtdAnalytics.videoAdImpressionHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.videoAdErrorHandler.called).to.equal(false);
      expect(global.window.atmtdAnalytics.videoAdStartedHandler.called).to.equal(false);
    });

    it('Should register all video events when includeEvents is omitted', () => {
      spec.enableAnalytics({
        provider: 'automatadAnalytics',
        options: {}
      });

      events.emit('videoAdError', { type: 'videoAdError' });
      events.emit('videoAdStarted', { type: 'videoAdStarted' });

      expect(global.window.atmtdAnalytics.videoAdErrorHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.videoAdStartedHandler.calledOnce).to.equal(true);
    });

    it('Should not replay excluded video events from event history', () => {
      sandbox.restore();
      sandbox = sinon.createSandbox();
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      sandbox.stub(events, 'getEvents').returns([
        { eventType: 'videoAdError', args: { type: 'videoAdError' }, sequence: 1 },
        { eventType: 'videoAdStarted', args: { type: 'videoAdStarted' }, sequence: 2 }
      ]);
      videoObj = {};
      VIDEO_EVENTS.forEach(([, handler]) => { videoObj[handler] = sandbox.spy(); });
      videoObj.videoAdQuartileHandler = sandbox.spy();
      videoObj.init = sandbox.spy();
      global.window.atmtdAnalytics = videoObj;

      spec.enableAnalytics({
        ...CONFIG_WITH_VIDEO,
        excludeEvents: ['videoAdError']
      });

      expect(global.window.atmtdAnalytics.videoAdErrorHandler.called).to.equal(false);
      expect(global.window.atmtdAnalytics.videoAdStartedHandler.calledOnce).to.equal(true);
    });
  });

  describe('Behaviour of adTime quartile sampling', () => {
    let videoObj;
    before(() => {
      events.addEvents([...VIDEO_EVENTS.map(([eventType]) => eventType), 'videoAdTime']);
    });
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.stub(events, 'getEvents').returns([]);
      sandbox.stub(utils, 'logMessage');
      sandbox.stub(utils, 'logError');
      videoObj = {};
      VIDEO_EVENTS.forEach(([, handler]) => { videoObj[handler] = sandbox.spy(); });
      videoObj.videoAdQuartileHandler = sandbox.spy();
      videoObj.init = sandbox.spy();
      global.window.atmtdAnalytics = videoObj;
      exports.resetQuartileState();
    });
    afterEach(() => {
      resetAdapter();
      sandbox.restore();
    });

    it('Should sample adTime into first/mid/third quartile events and drop other ticks', () => {
      spec.enableAnalytics(CONFIG_WITH_VIDEO);
      const ad = { adId: 'ad-1', duration: 40 };

      events.emit('videoAdTime', { ...ad, time: 5 });
      events.emit('videoAdTime', { ...ad, time: 10 });
      events.emit('videoAdTime', { ...ad, time: 10.5 });
      events.emit('videoAdTime', { ...ad, time: 20 });
      events.emit('videoAdTime', { ...ad, time: 21 });
      events.emit('videoAdTime', { ...ad, time: 30 });
      events.emit('videoAdTime', { ...ad, time: 35 });

      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.callCount).to.equal(3);
      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.getCall(0).args[0].quartile).to.equal('firstQuartile');
      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.getCall(1).args[0].quartile).to.equal('midpoint');
      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.getCall(2).args[0].quartile).to.equal('thirdQuartile');
      expect(mileAnalyticsBridge.events).to.have.lengthOf(0);
    });

    it('Should not re-fire the same quartile for the same ad', () => {
      spec.enableAnalytics(CONFIG_WITH_VIDEO);
      const ad = { adId: 'ad-2', duration: 20, time: 5 };

      events.emit('videoAdTime', ad);
      events.emit('videoAdTime', ad);
      events.emit('videoAdTime', ad);

      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.calledOnce).to.equal(true);
      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.firstCall.args[0].quartile).to.equal('firstQuartile');
    });

    it('Should reset quartile state on videoAdStarted so the next ad can fire quartiles', () => {
      spec.enableAnalytics(CONFIG_WITH_VIDEO);
      const ad = { adId: 'ad-3', duration: 20 };

      events.emit('videoAdTime', { ...ad, time: 5 });
      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.calledOnce).to.equal(true);

      events.emit('videoAdStarted', ad);
      events.emit('videoAdTime', { ...ad, time: 5 });
      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.callCount).to.equal(2);
    });

    it('Should not listen for adTime when videoAdQuartile is excluded', () => {
      spec.enableAnalytics({
        ...CONFIG_WITH_VIDEO,
        excludeEvents: ['videoAdQuartile']
      });

      events.emit('videoAdTime', { adId: 'ad-4', time: 10, duration: 20 });
      expect(global.window.atmtdAnalytics.videoAdQuartileHandler.called).to.equal(false);
    });

    it('Should queue videoAdQuartile when its handler is not implemented', () => {
      delete global.window.atmtdAnalytics.videoAdQuartileHandler;
      spec.enableAnalytics(CONFIG_WITH_VIDEO);

      events.emit('videoAdTime', { adId: 'ad-5', time: 10, duration: 20 });

      expect(mileAnalyticsBridge.events).to.have.lengthOf(1);
      expect(mileAnalyticsBridge.events[0][0]).to.equal('videoAdQuartile');
    });

    it('Should queue videoAdQuartile when aggregator is not loaded', () => {
      global.window.atmtdAnalytics = undefined;
      spec.enableAnalytics(CONFIG_WITH_VIDEO);

      events.emit('videoAdTime', { adId: 'ad-6', time: 10, duration: 20 });

      expect(mileAnalyticsBridge.events.map((entry) => entry[0])).to.deep.equal(['init', 'videoAdQuartile']);
      expect(mileAnalyticsBridge.events[1][1].quartile).to.equal('firstQuartile');
    });

    it('Should not re-queue the same quartile while flush retries videoAdStarted', () => {
      clock = sandbox.useFakeTimers({ shouldClearNativeTimers: true });
      global.window.atmtdAnalytics = undefined;
      spec.enableAnalytics(CONFIG_WITH_VIDEO);
      exports.resetQuartileState();

      const ad = { adId: 'ad-retry', duration: 20 };
      const quartileEntries = () => mileAnalyticsBridge.events.filter((entry) => entry[0] === 'videoAdQuartile');

      events.emit('videoAdStarted', ad);
      events.emit('videoAdTime', { ...ad, time: 5 });
      expect(quartileEntries()).to.have.lengthOf(1);

      mileAnalyticsBridge.flush();
      events.emit('videoAdTime', { ...ad, time: 5 });
      events.emit('videoAdTime', { ...ad, time: 6 });

      expect(quartileEntries()).to.have.lengthOf(1);
      expect(mileAnalyticsBridge.events.some((entry) => entry[0] === 'videoAdTime')).to.equal(false);
    });
  });

  describe('Prettylog fn tests', () => {
    beforeEach(() => {
      sandbox = sinon.createSandbox();
      sandbox.spy(utils, 'logInfo');
      sandbox.spy(utils, 'logError');
      exports.isLoggingEnabled = true;
    });

    afterEach(() => {
      sandbox.restore();
    });

    it('Should call logMessage once in normal mode', () => {
      exports.prettyLog('status', 'Hello world');
      expect(utils.logInfo.callCount).to.equal(1);
    });

    it('Should call logMessage twice in group mode and have the cb called', () => {
      const spy = sandbox.spy();
      exports.prettyLog('status', 'Hello world', true, spy);
      expect(utils.logInfo.callCount).to.equal(2);
      expect(spy.called).to.equal(true);
    });

    it('Should call logMessage twice in group mode and have the cb which throws an error', () => {
      const spy = sandbox.stub().throws();
      exports.prettyLog('status', 'Hello world', true, spy);
      expect(utils.logInfo.callCount).to.equal(2);
      expect(utils.logError.called).to.equal(true);
    });
  });
});
