import {
  __testing__,
  EXTERNAL_SIGNAL_KEY,
  EXTERNAL_SIGNAL_MILE_COHORT,
  EXTERNAL_SIGNAL_OTHER_COHORT,
  FLOORS_COHORT_FAILED,
  FLOORS_COHORT_FLOORED_DYNAMIC,
  FLOORS_COHORT_FLOORED_OTHER,
  FLOORS_COHORT_FLOORED_PREFETCHED,
  FLOORS_COHORT_FLOORED_STATIC,
  FLOORS_COHORT_KEY,
  FLOORS_COHORT_SKIPPED,
  FLOORS_COHORT_SKIPPED_OTHER,
  getTargetingData,
  getTargetingFromRuntime,
  init,
  loadRuntimeScript,
  MILE_AD_TYPE_KEY,
  mileRtdSubmodule,
  onAuctionEndEvent,
  onAuctionInitEvent,
  onBidResponseEvent,
  PREBID_EMPTY_AUCTION_GAM_VALUE_FALSE,
  PREBID_EMPTY_AUCTION_GAM_VALUE_TRUE,
  PREBID_FLOORED_GAM_KEY_NAME,
  PREBID_FLOORED_GAM_VALUE_FLOORED,
  PREBID_FLOORED_GAM_VALUE_SKIPPED,
  PREBID_FLOORED_GAM_VALUE_ZERO,
  setAdUnitTargeting,
} from "modules/mileRtdProvider.js";
import { loadExternalScriptStub } from "test/mocks/adloaderStub.js";

describe("mile RTD provider", function () {
  let sandbox;

  function flushPromises() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function createMockAdUnit({ code, gpid, pbadslot, adserverTargeting } = {}) {
    return {
      code,
      ortb2Imp: {
        ext: {
          gpid,
          data: {
            pbadslot,
          },
        },
      },
      adserverTargeting,
    };
  }

  function floorBid({
    skipped = false,
    fetchStatus = "success",
    location = "fetch",
    modelVersion = "model-1",
    floorData,
  } = {}) {
    if (floorData === null) return {};
    return {
      floorData: floorData || { skipped, fetchStatus, location, modelVersion },
    };
  }

  function flooredGetFloor(floor) {
    return sandbox.stub().returns({ floor, currency: "USD" });
  }

  function makeUnit({
    code,
    gpid,
    pbadslot,
    bid = floorBid(),
    getFloor,
    sizes = [[300, 250]],
    mediaTypes,
  } = {}) {
    const adUnit = createMockAdUnit({ code, gpid, pbadslot });
    const resolvedMediaTypes = mediaTypes || { banner: { sizes } };
    adUnit.mediaTypes = resolvedMediaTypes;
    adUnit.bids = [bid];
    const bidderBid = {
      adUnitCode: code,
      ortb2Imp: adUnit.ortb2Imp,
      mediaTypes: resolvedMediaTypes,
      getFloor: getFloor === undefined ? flooredGetFloor(1.5) : getFloor,
      floorData: bid.floorData,
    };
    return { adUnit, bidderBid };
  }

  function auctionFromUnits(units, { auctionId = "auc-1", bidsReceived } = {}) {
    return {
      auctionId,
      adUnitCodes: units.map((unit) => unit.adUnit.code),
      adUnits: units.map((unit) => unit.adUnit),
      bidderRequests: [{ bids: units.map((unit) => unit.bidderBid) }],
      bidsReceived:
        bidsReceived !== undefined
          ? bidsReceived
          : units.map((unit) => ({ adUnitCode: unit.adUnit.code })),
    };
  }

  function mileFloorsValue(status, received) {
    return `${status}_${
      received
        ? PREBID_EMPTY_AUCTION_GAM_VALUE_FALSE
        : PREBID_EMPTY_AUCTION_GAM_VALUE_TRUE
    }`;
  }

  beforeEach(function () {
    sandbox = sinon.createSandbox();
    __testing__.setModuleParams({});
    delete window.mileRtdRuntime;
    delete window.customRuntimeGlobal;
    delete window.mileRtdRuntimeUtils;
  });

  afterEach(function () {
    sandbox.restore();
    __testing__.setModuleParams({});
    delete window.mileRtdRuntime;
    delete window.customRuntimeGlobal;
    delete window.mileRtdRuntimeUtils;
  });

  describe("mileRtdSubmodule", function () {
    it("registers with expected name and gvlid", function () {
      expect(mileRtdSubmodule.name).to.equal("mile");
      expect(mileRtdSubmodule.gvlid).to.equal(1464);
    });
  });

  describe("adxFloors", function () {
    describe("products gating", function () {
      it("does not load a script when products is missing", function () {
        expect(init({ params: {} })).to.equal(true);
        expect(loadExternalScriptStub.called).to.equal(false);
      });

      it("does not load a script when adxFloors is not a product", function () {
        init({
          params: {
            products: ["pbFloors"],
            adxFloors: {
              runtimeScriptUrl: "https://cdn.example.com/mile-runtime.js",
            },
          },
        });
        expect(loadExternalScriptStub.called).to.equal(false);
      });

      it("does not load a script when adxFloors has no runtimeScriptUrl", function () {
        expect(
          init({ params: { products: ["adxFloors"], adxFloors: {} } }),
        ).to.equal(true);
        expect(loadExternalScriptStub.called).to.equal(false);
      });

      it("loads the runtime script when adxFloors and runtimeScriptUrl are set", function () {
        init({
          params: {
            products: ["adxFloors"],
            adxFloors: {
              runtimeScriptUrl: "https://cdn.example.com/mile-runtime.js",
            },
          },
        });
        expect(loadExternalScriptStub.calledOnce).to.equal(true);
        expect(loadExternalScriptStub.firstCall.args[0]).to.equal(
          "https://cdn.example.com/mile-runtime.js",
        );
      });

      it("loads the runtime script only once", async function () {
        __testing__.setModuleParams({
          products: ["adxFloors"],
          adxFloors: {
            runtimeScriptUrl: "https://cdn.example.com/mile-runtime.js",
          },
        });
        await Promise.all([loadRuntimeScript(), loadRuntimeScript()]);
        expect(loadExternalScriptStub.calledOnce).to.equal(true);
      });

      it("runs the runtime path and does not write pbFloors keys", async function () {
        __testing__.setModuleParams({ products: ["adxFloors"], adxFloors: {} });
        const runtimeStub = sandbox.stub().returns({ "div-1": "seg" });
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };
        const unit = makeUnit({ code: "div-1" });
        const auction = auctionFromUnits([unit]);

        onAuctionInitEvent(auction);
        await flushPromises();
        const targeting = getTargetingData(["div-1"], {}, {}, auction);

        expect(runtimeStub.called).to.equal(true);
        expect(targeting).to.deep.equal({});
        expect(auction.adUnits[0].adserverTargeting).to.deep.equal({
          mile_rtd: "seg",
        });
        expect(auction.adUnits[0].ortb2Imp.ext.data.mile).to.equal(undefined);
      });
    });

    describe("getTargetingFromRuntime", function () {
      it("resolves null when runtime global is missing", async function () {
        const result = await getTargetingFromRuntime({ adUnitCodes: ["ad-1"] });
        expect(result).to.equal(null);
      });

      it("uses default runtime global when available", async function () {
        const runtimeResult = { "div-gpt-ad-1": "segment_a" };
        const runtimeStub = sandbox.stub().returns(runtimeResult);
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };

        const snapshot = { adUnitCodes: ["ad-1"] };
        const context = { mode: "auctionInit" };
        const result = await getTargetingFromRuntime(snapshot, context);

        expect(result).to.deep.equal(runtimeResult);
        expect(runtimeStub.calledOnceWith(snapshot, context)).to.equal(true);
      });

      it("uses custom runtime global name when configured", async function () {
        __testing__.setModuleParams({
          products: ["adxFloors"],
          adxFloors: { runtimeGlobalName: "customRuntimeGlobal" },
        });
        const runtimeResult = { "div-gpt-ad-2": "segment_b" };
        window.customRuntimeGlobal = {
          getMileTargetingByAdUnit: sandbox.stub().returns(runtimeResult),
        };

        const result = await getTargetingFromRuntime({ adUnitCodes: ["ad-2"] });
        expect(result).to.deep.equal(runtimeResult);
      });

      it("resolves null when runtime function throws", async function () {
        window.mileRtdRuntime = {
          getMileTargetingByAdUnit: sandbox
            .stub()
            .throws(new Error("runtime failed")),
        };

        const result = await getTargetingFromRuntime({ adUnitCodes: ["ad-1"] });
        expect(result).to.equal(null);
      });
    });

    describe("setAdUnitTargeting", function () {
      it("returns false when ad units are unavailable", function () {
        const result = setAdUnitTargeting({ "div-gpt-ad-1": "value-1" }, []);
        expect(result).to.equal(false);
      });

      it("merges mile_rtd targeting using code, gpid, and pbadslot", function () {
        const adUnitWithCode = createMockAdUnit({
          code: "div-gpt-ad-1",
          gpid: "/123/home/top",
          adserverTargeting: { existing: "targeting" },
        });
        const adUnitWithGpid = createMockAdUnit({
          code: "unknown-slot",
          gpid: "/123/home/path-only",
        });
        const adUnitWithPbadslot = createMockAdUnit({
          code: "unknown-2",
          pbadslot: "/123/home/pbadslot-only",
        });
        const adUnitWithoutMatch = createMockAdUnit({
          code: "unknown-3",
          gpid: "/123/home/no-match",
        });

        const result = setAdUnitTargeting(
          {
            "div-gpt-ad-1": "segment_a",
            "/123/home/path-only": "segment_b",
            "/123/home/pbadslot-only": "segment_c",
          },
          [
            adUnitWithCode,
            adUnitWithGpid,
            adUnitWithPbadslot,
            adUnitWithoutMatch,
          ],
        );

        expect(result).to.equal(true);
        expect(adUnitWithCode.adserverTargeting).to.deep.equal({
          existing: "targeting",
          mile_rtd: "segment_a",
        });
        expect(adUnitWithGpid.adserverTargeting).to.deep.equal({
          mile_rtd: "segment_b",
        });
        expect(adUnitWithPbadslot.adserverTargeting).to.deep.equal({
          mile_rtd: "segment_c",
        });
        expect(adUnitWithoutMatch.adserverTargeting).to.equal(undefined);
      });
    });

    describe("onAuctionInitEvent", function () {
      it("applies runtime targeting even when flooring is not enforced", async function () {
        __testing__.setModuleParams({ products: ["adxFloors"], adxFloors: {} });
        const runtimeStub = sandbox
          .stub()
          .returns({ "div-gpt-ad-1": "segment_a" });
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };

        onAuctionInitEvent({
          adUnitCodes: ["ad-1"],
          bidderRequests: [
            { bids: [{ floorData: { enforcements: { enforceJS: false } } }] },
          ],
        });
        await flushPromises();

        expect(runtimeStub.called).to.equal(true);
      });

      it("extracts snapshot and applies targeting when flooring is enforced", async function () {
        __testing__.setModuleParams({ products: ["adxFloors"], adxFloors: {} });
        const runtimeStub = sandbox
          .stub()
          .returns({ "div-gpt-ad-1": "segment_a" });
        const adUnit = createMockAdUnit({ code: "div-gpt-ad-1" });
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };
        window.mileRtdRuntimeUtils = {
          extractAuctionSnapshot: sandbox
            .stub()
            .returns({ adUnitCodes: ["ad-1"] }),
        };
        onAuctionInitEvent({
          adUnitCodes: ["ad-1"],
          adUnits: [adUnit],
          bidderRequests: [
            { bids: [{ floorData: { enforcements: { enforceJS: true } } }] },
          ],
        });
        await flushPromises();

        expect(
          window.mileRtdRuntimeUtils.extractAuctionSnapshot.calledOnce,
        ).to.equal(true);
        expect(runtimeStub.calledOnce).to.equal(true);
        expect(runtimeStub.firstCall.args[1]).to.deep.equal({
          mode: "auctionInit",
        });
        expect(adUnit.adserverTargeting).to.deep.equal({
          mile_rtd: "segment_a",
        });
      });
    });

    describe("onBidResponseEvent", function () {
      it("does nothing when bidResponse lacks adUnitCode", async function () {
        __testing__.setModuleParams({ products: ["adxFloors"], adxFloors: {} });
        const runtimeStub = sandbox.stub().returns({});
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };

        onBidResponseEvent(
          {},
          {},
          {},
          {
            adUnitCodes: ["ad-1"],
            bidderRequests: [
              { bids: [{ floorData: { enforcements: { enforceJS: true } } }] },
            ],
          },
        );
        await flushPromises();

        expect(runtimeStub.called).to.equal(false);
      });

      it("applies runtime targeting even when flooring is not enforced", async function () {
        __testing__.setModuleParams({ products: ["adxFloors"], adxFloors: {} });
        const runtimeStub = sandbox.stub().returns({});
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };

        onBidResponseEvent(
          { adUnitCode: "ad-1" },
          {},
          {},
          {
            adUnitCodes: ["ad-1"],
            bidderRequests: [
              { bids: [{ floorData: { enforcements: { enforceJS: false } } }] },
            ],
          },
        );
        await flushPromises();

        expect(runtimeStub.called).to.equal(true);
      });

      it("adds adUnitCode to snapshot and calls runtime with bidResponse context", async function () {
        __testing__.setModuleParams({ products: ["adxFloors"], adxFloors: {} });
        const runtimeStub = sandbox.stub().returns({});
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };
        window.mileRtdRuntimeUtils = {
          extractAuctionSnapshot: sandbox
            .stub()
            .returns({ adUnitCodes: ["ad-1"] }),
        };

        const bidResponse = { adUnitCode: "ad-2", requestId: "request-1" };
        onBidResponseEvent(
          bidResponse,
          {},
          {},
          {
            adUnitCodes: ["ad-1"],
            bidderRequests: [
              { bids: [{ floorData: { enforcements: { enforceJS: true } } }] },
            ],
          },
        );
        await flushPromises();

        expect(runtimeStub.calledOnce).to.equal(true);
        const [snapshot, context] = runtimeStub.firstCall.args;
        expect(snapshot.adUnitCodes).to.deep.equal(["ad-1", "ad-2"]);
        expect(context.mode).to.equal("bidResponse");
        expect(context.bidResponse).to.equal(bidResponse);
      });
    });
  });

  describe("pbFloors", function () {
    function configure(pbFloors = {}) {
      __testing__.setModuleParams({ products: ["pbFloors"], pbFloors });
    }

    describe("applicability", function () {
      it("writes nothing when products is missing", async function () {
        const runtimeStub = sandbox.stub().returns({ "div-1": "seg" });
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };
        const auction = auctionFromUnits([makeUnit({ code: "div-1" })]);

        onAuctionInitEvent(auction);
        await flushPromises();
        const targeting = getTargetingData(["div-1"], {}, {}, auction);

        expect(runtimeStub.called).to.equal(false);
        expect(targeting).to.deep.equal({});
        expect(auction.adUnits[0].ortb2Imp.ext.data.mile).to.equal(undefined);
      });

      it("writes nothing when products is empty", function () {
        __testing__.setModuleParams({ products: [], pbFloors: {} });
        const auction = auctionFromUnits([makeUnit({ code: "div-1" })]);
        onAuctionInitEvent(auction);
        expect(getTargetingData(["div-1"], {}, {}, auction)).to.deep.equal({});
        expect(auction.adUnits[0].ortb2Imp.ext.data.mile).to.equal(undefined);
      });

      it("writes pbFloors keys and does not call the runtime", async function () {
        configure();
        const runtimeStub = sandbox.stub().returns({ "div-1": "seg" });
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };
        const auction = auctionFromUnits([makeUnit({ code: "div-1" })]);

        onAuctionInitEvent(auction);
        await flushPromises();
        const targeting = getTargetingData(["div-1"], {}, {}, auction);

        expect(runtimeStub.called).to.equal(false);
        expect(targeting["div-1"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
          mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
        );
        expect(auction.adUnits[0].ortb2Imp.ext.data.mile).to.deep.equal(
          targeting["div-1"],
        );
      });

      it("writes pbFloors keys and mile_rtd when both products are enabled", async function () {
        __testing__.setModuleParams({
          products: ["pbFloors", "adxFloors"],
          pbFloors: {},
          adxFloors: {},
        });
        const runtimeStub = sandbox.stub().returns({ "div-1": "seg" });
        window.mileRtdRuntime = { getMileTargetingByAdUnit: runtimeStub };
        const auction = auctionFromUnits([makeUnit({ code: "div-1" })]);

        onAuctionInitEvent(auction);
        await flushPromises();
        const targeting = getTargetingData(["div-1"], {}, {}, auction);

        expect(runtimeStub.called).to.equal(true);
        expect(targeting["div-1"][FLOORS_COHORT_KEY]).to.equal(
          FLOORS_COHORT_FLOORED_DYNAMIC,
        );
        expect(auction.adUnits[0].adserverTargeting).to.deep.equal({
          mile_rtd: "seg",
        });
      });

      it("returns no targeting when the ad unit was never recorded", function () {
        configure();
        const targeting = getTargetingData(["div-1"], {}, {}, {
          auctionId: "auc-miss",
          adUnits: [createMockAdUnit({ code: "div-1" })],
          bidsReceived: [],
        });
        expect(targeting).to.deep.equal({});
      });
    });

    function runPbFloorsKvpDescribes({ key }) {
      const usesGpid = key === "gpid";
      const code = "div-1";
      const gpid = "/123/slot";

      function configureKey(pbFloors = {}) {
        const config = { ...pbFloors };
        if (usesGpid) config.key = "gpid";
        configure(config);
      }

      function singleAuction(overrides = {}) {
        const { bidsReceived, auctionId, bidderBids, ...unitOverrides } = overrides;
        const unit = makeUnit({
          code,
          ...(usesGpid ? { gpid } : {}),
          ...unitOverrides,
        });
        const auction = auctionFromUnits([unit], {
          auctionId: auctionId || "auc-1",
          bidsReceived,
        });
        if (bidderBids) auction.bidderRequests = [{ bids: bidderBids }];
        return auction;
      }

      function expectFloorId() {
        if (!usesGpid) return;
        expect(__testing__.getFloorStates()[gpid]).to.not.equal(undefined);
        expect(__testing__.getFloorStates()[code]).to.equal(undefined);
      }

      function settle(auction, { end = false } = {}) {
        onAuctionInitEvent(auction);
        const targeting = getTargetingData([code], {}, {}, auction);
        expectFloorId();
        expect(auction.bidsReceived.every((bid) => bid.ortb2Imp === undefined)).to.equal(true);
        if (end) {
          onAuctionEndEvent(auction);
          expect(auction.adUnits[0].ortb2Imp.ext.data.mile).to.deep.equal(
            targeting[code],
          );
        }
        return targeting;
      }

      describe("mile_floors", function () {
        it("floored + bid received", function () {
          configureKey();
          const auction = singleAuction();
          const targeting = settle(auction, { end: true });
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
          );
        });

        it("floored + no bid", function () {
          configureKey();
          const auction = singleAuction({ bidsReceived: [] });
          const targeting = settle(auction, { end: true });
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, false),
          );
        });

        it("zero + bid received when getFloor returns 0.01", function () {
          configureKey();
          const auction = singleAuction({ getFloor: flooredGetFloor(0.01) });
          const targeting = settle(auction, { end: true });
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_ZERO, true),
          );
        });

        it("zero + bid received when getFloor returns 0", function () {
          configureKey();
          const auction = singleAuction({ getFloor: flooredGetFloor(0) });
          const targeting = settle(auction, { end: true });
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_ZERO, true),
          );
        });

        it("skipped + bid received", function () {
          configureKey();
          const auction = singleAuction({
            bid: floorBid({ skipped: true, fetchStatus: "success" }),
          });
          const targeting = settle(auction, { end: true });
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_SKIPPED, true),
          );
        });

        it("omits mile_floors when status is never determined", function () {
          configureKey({ externalSignal: false });
          const auction = singleAuction();
          const targeting = settle(auction);
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(undefined);
        });

        it("stays zero when getFloor returns an empty object", function () {
          configureKey();
          const auction = singleAuction({ getFloor: sandbox.stub().returns({}) });
          const targeting = settle(auction);
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_ZERO, true),
          );
        });

        it("stays zero when getFloor is missing", function () {
          configureKey();
          const auction = singleAuction({ getFloor: null });
          const targeting = settle(auction);
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_ZERO, true),
          );
        });

        it("uses the highest floor across sizes", function () {
          configureKey();
          const getFloor = sandbox.stub().callsFake(({ size }) => {
            return {
              floor: size[0] === 728 ? 2.0 : 0.5,
              currency: "USD",
            };
          });
          const auction = singleAuction({
            getFloor,
            sizes: [[300, 250], [728, 90]],
          });
          const targeting = settle(auction);
          expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
          );
          expect(__testing__.getFloorStates()[usesGpid ? gpid : code].banner.value).to.equal(2);
        });
      });

      describe("flooring_cohorts", function () {
        function expectCohort(bid, cohort, pbFloors = {}) {
          configureKey(pbFloors);
          const auction = singleAuction({ bid });
          const targeting = settle(auction);
          expect(targeting[code][FLOORS_COHORT_KEY]).to.equal(cohort);
        }

        it("failed_mile when the first bid has no floorData", function () {
          expectCohort(floorBid({ floorData: null }), FLOORS_COHORT_FAILED);
        });

        it("failed_mile when skip is a fetch timeout", function () {
          expectCohort(
            floorBid({ skipped: true, fetchStatus: "timeout" }),
            FLOORS_COHORT_FAILED,
          );
        });

        it("failed_mile when skip is a fetch error", function () {
          expectCohort(
            floorBid({ skipped: true, fetchStatus: "error" }),
            FLOORS_COHORT_FAILED,
          );
        });

        it("skipped_mile when the auction is skipped after a successful fetch", function () {
          expectCohort(
            floorBid({ skipped: true, fetchStatus: "success" }),
            FLOORS_COHORT_SKIPPED,
          );
        });

        it("floored_dynamic_mile for a successful fetch", function () {
          expectCohort(floorBid(), FLOORS_COHORT_FLOORED_DYNAMIC);
        });

        it("floored_prefetched_mile for setConfig floors that are not mileDefault", function () {
          expectCohort(
            floorBid({ location: "setConfig", modelVersion: "cached" }),
            FLOORS_COHORT_FLOORED_PREFETCHED,
          );
        });

        it("floored_static_mile for mileDefault setConfig floors", function () {
          expectCohort(
            floorBid({ location: "setConfig", modelVersion: "mileDefault" }),
            FLOORS_COHORT_FLOORED_STATIC,
          );
        });

        it("floored_static_mile when location is unknown", function () {
          expectCohort(
            floorBid({ location: "unknown" }),
            FLOORS_COHORT_FLOORED_STATIC,
          );
        });

        it("skipped_other when externalSignal is false and floorData is missing", function () {
          expectCohort(
            floorBid({ floorData: null }),
            FLOORS_COHORT_SKIPPED_OTHER,
            { externalSignal: false },
          );
        });

        it("skipped_other when externalSignal is false and the auction is skipped", function () {
          expectCohort(
            floorBid({ skipped: true }),
            FLOORS_COHORT_SKIPPED_OTHER,
            { externalSignal: false },
          );
        });

        it("floored_other when externalSignal is false and the auction is not skipped", function () {
          expectCohort(floorBid(), FLOORS_COHORT_FLOORED_OTHER, {
            externalSignal: false,
          });
        });
      });

      describe("external_signal", function () {
        it("mile_cohort when externalSignal is omitted", function () {
          configureKey();
          const targeting = settle(singleAuction());
          expect(targeting[code][EXTERNAL_SIGNAL_KEY]).to.equal(
            EXTERNAL_SIGNAL_MILE_COHORT,
          );
        });

        if (!usesGpid) {
          it("mile_cohort when pbFloors config is omitted", function () {
            __testing__.setModuleParams({ products: ["pbFloors"] });
            const auction = singleAuction();
            onAuctionInitEvent(auction);
            const targeting = getTargetingData([code], {}, {}, auction);
            expect(targeting[code][EXTERNAL_SIGNAL_KEY]).to.equal(
              EXTERNAL_SIGNAL_MILE_COHORT,
            );
          });
        }

        it("mile_cohort when externalSignal is true", function () {
          configureKey({ externalSignal: true });
          const targeting = settle(singleAuction());
          expect(targeting[code][EXTERNAL_SIGNAL_KEY]).to.equal(
            EXTERNAL_SIGNAL_MILE_COHORT,
          );
        });

        it("other_cohort when externalSignal is false", function () {
          configureKey({ externalSignal: false });
          const targeting = settle(singleAuction());
          expect(targeting[code][EXTERNAL_SIGNAL_KEY]).to.equal(
            EXTERNAL_SIGNAL_OTHER_COHORT,
          );
        });
      });

      describe("mile_ad_type", function () {
        it("walks fi, r-1, r-2, r-3, then stays at r-4", function () {
          configureKey();
          const expected = ["fi", "r-1", "r-2", "r-3", "r-4", "r-4"];
          expected.forEach((value, index) => {
            const auction = singleAuction({ auctionId: `auc-${index}` });
            onAuctionInitEvent(auction);
            const targeting = getTargetingData([code], {}, {}, auction);
            expectFloorId();
            expect(targeting[code][MILE_AD_TYPE_KEY]).to.equal(value);
          });
        });
      });
    }

    describe("single ad unit, key adunitcode", function () {
      runPbFloorsKvpDescribes({ key: "adunitcode" });
    });

    describe("single ad unit, key gpid", function () {
      runPbFloorsKvpDescribes({ key: "gpid" });
    });

    describe("ad unit id identity", function () {
      const sharedGpid = "/123/slot";

      function pair({ gpid = sharedGpid, pbadslot, getFloorA, getFloorB, bidsReceived, auctionId, includeGpid = true } = {}) {
        const slot = includeGpid ? { gpid } : {};
        const unitA = makeUnit({
          code: "div-a",
          ...slot,
          pbadslot,
          getFloor: getFloorA,
        });
        const unitB = makeUnit({
          code: "div-b",
          ...slot,
          pbadslot,
          getFloor: getFloorB,
        });
        return auctionFromUnits([unitA, unitB], { auctionId, bidsReceived });
      }

      describe("distinct codes, same gpid, key gpid", function () {
        it("shares one ad unit id and the same four KVPs", function () {
          configure({ key: "gpid" });
          const auction = pair({ auctionId: "shared-1" });
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-a", "div-b"], {}, {}, auction);

          expect(__testing__.getFloorStates()[sharedGpid]).to.not.equal(undefined);
          expect(__testing__.getFloorStates()["div-a"]).to.equal(undefined);
          expect(__testing__.getFloorStates()["div-b"]).to.equal(undefined);
          expect(targeting["div-a"]).to.deep.equal(targeting["div-b"]);
          expect(Object.keys(targeting["div-a"])).to.have.members([
            PREBID_FLOORED_GAM_KEY_NAME,
            FLOORS_COHORT_KEY,
            EXTERNAL_SIGNAL_KEY,
            MILE_AD_TYPE_KEY,
          ]);
          expect(auction.adUnits[0].ortb2Imp.ext.data.mile).to.deep.equal(
            auction.adUnits[1].ortb2Imp.ext.data.mile,
          );
        });

        it("marks both codes not empty when only one code received a bid", function () {
          configure({ key: "gpid" });
          const auction = pair({
            auctionId: "shared-bid",
            bidsReceived: [{ adUnitCode: "div-a" }],
          });
          expect(auction.bidsReceived[0].ortb2Imp).to.equal(undefined);
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-a", "div-b"], {}, {}, auction);
          onAuctionEndEvent(auction);
          const expected = mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true);
          expect(targeting["div-a"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(expected);
          expect(targeting["div-b"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(expected);
          expect(auction.adUnits[0].ortb2Imp.ext.data.mile).to.deep.equal(targeting["div-a"]);
          expect(auction.adUnits[1].ortb2Imp.ext.data.mile).to.deep.equal(targeting["div-b"]);
        });

        it("marks both codes empty when no bid was received", function () {
          configure({ key: "gpid" });
          const auction = pair({
            auctionId: "shared-empty",
            bidsReceived: [],
          });
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-a", "div-b"], {}, {}, auction);
          const expected = mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, false);
          expect(targeting["div-a"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(expected);
          expect(targeting["div-b"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(expected);
        });

        it("increments refreshCount once for a shared gpid", function () {
          configure({ key: "gpid" });
          const first = pair({ auctionId: "shared-r0" });
          onAuctionInitEvent(first);
          const firstTargeting = getTargetingData(["div-a", "div-b"], {}, {}, first);
          expect(firstTargeting["div-a"][MILE_AD_TYPE_KEY]).to.equal("fi");
          expect(firstTargeting["div-b"][MILE_AD_TYPE_KEY]).to.equal("fi");

          const second = pair({ auctionId: "shared-r1" });
          onAuctionInitEvent(second);
          const secondTargeting = getTargetingData(["div-a", "div-b"], {}, {}, second);
          expect(secondTargeting["div-a"][MILE_AD_TYPE_KEY]).to.equal("r-1");
          expect(secondTargeting["div-b"][MILE_AD_TYPE_KEY]).to.equal("r-1");
        });

        it("shares an ad unit id via pbadslot when gpid is missing", function () {
          configure({ key: "gpid" });
          const auction = pair({
            auctionId: "pbadslot-1",
            includeGpid: false,
            pbadslot: "/123/slot",
          });
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-a", "div-b"], {}, {}, auction);
          expect(__testing__.getFloorStates()["/123/slot"]).to.not.equal(undefined);
          expect(__testing__.getFloorStates()["div-a"]).to.equal(undefined);
          expect(targeting["div-a"]).to.deep.equal(targeting["div-b"]);
        });

        it("skips a unit that has neither gpid nor pbadslot", function () {
          configure({ key: "gpid" });
          const kept = makeUnit({ code: "div-a", gpid: sharedGpid });
          const skipped = makeUnit({ code: "div-b" });
          const auction = auctionFromUnits([kept, skipped], { auctionId: "skip-1" });
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-a", "div-b"], {}, {}, auction);
          expect(targeting["div-a"]).to.not.equal(undefined);
          expect(targeting["div-b"]).to.equal(undefined);
          expect(__testing__.getFloorStates()[sharedGpid]).to.not.equal(undefined);
          expect(__testing__.getFloorStates()["div-b"]).to.equal(undefined);
        });
      });

      describe("distinct codes, same gpid, key adunitcode", function () {
        it("keeps independent ad unit ids when getFloor differs", function () {
          configure();
          const auction = pair({
            auctionId: "codes-1",
            getFloorA: flooredGetFloor(1.5),
            getFloorB: flooredGetFloor(0.01),
          });
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-a", "div-b"], {}, {}, auction);
          expect(__testing__.getFloorStates()["div-a"]).to.not.equal(undefined);
          expect(__testing__.getFloorStates()["div-b"]).to.not.equal(undefined);
          expect(__testing__.getFloorStates()[sharedGpid]).to.equal(undefined);
          expect(targeting["div-a"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
          );
          expect(targeting["div-b"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_ZERO, true),
          );
        });

        it("increments each code on its own", function () {
          configure();
          const first = pair({ auctionId: "codes-r0" });
          onAuctionInitEvent(first);
          const second = pair({ auctionId: "codes-r1" });
          onAuctionInitEvent(second);
          const secondTargeting = getTargetingData(["div-a", "div-b"], {}, {}, second);
          expect(secondTargeting["div-a"][MILE_AD_TYPE_KEY]).to.equal("r-1");
          expect(secondTargeting["div-b"][MILE_AD_TYPE_KEY]).to.equal("r-1");

          const onlyA = auctionFromUnits(
            [makeUnit({ code: "div-a", gpid: sharedGpid })],
            { auctionId: "codes-r2" },
          );
          onAuctionInitEvent(onlyA);
          const thirdTargeting = getTargetingData(["div-a"], {}, {}, onlyA);
          expect(thirdTargeting["div-a"][MILE_AD_TYPE_KEY]).to.equal("r-2");
          expect(__testing__.getFloorStates()["div-b"].banner.refreshCount).to.equal(1);
        });
      });

      describe("duplicate ad unit codes in one requestBids", function () {
        it("does not increment refreshCount for a duplicate ad unit", function () {
          configure();
          const first = makeUnit({ code: "div-1" });
          const duplicate = makeUnit({ code: "div-1" });
          const auction = {
            auctionId: "dup-units",
            adUnitCodes: ["div-1", "div-1"],
            adUnits: [first.adUnit, duplicate.adUnit],
            bidderRequests: [{ bids: [first.bidderBid] }],
            bidsReceived: [{ adUnitCode: "div-1" }],
          };
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-1"], {}, {}, auction);
          expect(targeting["div-1"][MILE_AD_TYPE_KEY]).to.equal("fi");
          expect(__testing__.getFloorStates()["div-1"].banner.refreshCount).to.equal(0);
          expect(first.adUnit.ortb2Imp.ext.data.mile[MILE_AD_TYPE_KEY]).to.equal("fi");
          expect(duplicate.adUnit.ortb2Imp.ext.data.mile[MILE_AD_TYPE_KEY]).to.equal("fi");
        });

        it("keeps the higher floor when bidder bids duplicate a code", function () {
          configure();
          const unit = makeUnit({ code: "div-1", getFloor: flooredGetFloor(0.5) });
          const higher = {
            ...unit.bidderBid,
            getFloor: flooredGetFloor(2.0),
          };
          const auction = auctionFromUnits([unit], { auctionId: "dup-bids" });
          auction.bidderRequests = [{ bids: [unit.bidderBid, higher] }];
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-1"], {}, {}, auction);
          expect(targeting["div-1"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
          );
          expect(__testing__.getFloorStates()["div-1"].banner.value).to.equal(2);
        });

        it("stays zero when every duplicate bid is at or below 0.01", function () {
          configure();
          const unit = makeUnit({ code: "div-1", getFloor: flooredGetFloor(0.01) });
          const lower = {
            ...unit.bidderBid,
            getFloor: flooredGetFloor(0),
          };
          const auction = auctionFromUnits([unit], { auctionId: "dup-zero" });
          auction.bidderRequests = [{ bids: [unit.bidderBid, lower] }];
          onAuctionInitEvent(auction);
          const targeting = getTargetingData(["div-1"], {}, {}, auction);
          expect(targeting["div-1"][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
            mileFloorsValue(PREBID_FLOORED_GAM_VALUE_ZERO, true),
          );
        });

        it("increments once on the next auction after a duplicate first auction", function () {
          configure();
          const firstUnit = makeUnit({ code: "div-1" });
          const duplicate = makeUnit({ code: "div-1" });
          onAuctionInitEvent({
            auctionId: "dup-then-1",
            adUnitCodes: ["div-1", "div-1"],
            adUnits: [firstUnit.adUnit, duplicate.adUnit],
            bidderRequests: [{ bids: [firstUnit.bidderBid] }],
            bidsReceived: [{ adUnitCode: "div-1" }],
          });
          const second = auctionFromUnits([makeUnit({ code: "div-1" })], {
            auctionId: "dup-then-2",
          });
          onAuctionInitEvent(second);
          const targeting = getTargetingData(["div-1"], {}, {}, second);
          expect(targeting["div-1"][MILE_AD_TYPE_KEY]).to.equal("r-1");
          expect(__testing__.getFloorStates()["div-1"].banner.refreshCount).to.equal(1);
        });
      });
    });

    describe("multiformat ad unit", function () {
      const code = "div-1";
      const mediaTypes = {
        banner: { sizes: [[300, 250], [728, 90]] },
        video: { playerSize: [640, 480] },
      };

      function multiAuction({ getFloor, bidsReceived, auctionId = "multi-1", bid } = {}) {
        const unit = makeUnit({
          code,
          mediaTypes,
          getFloor,
          bid,
        });
        return auctionFromUnits([unit], { auctionId, bidsReceived });
      }

      it("queries getFloor per format and keeps each format's highest floor", function () {
        configure();
        const getFloor = sandbox.stub().callsFake(({ mediaType, size }) => ({
          floor: mediaType === "video" ? 4 : size[0] === 728 ? 2 : 0.5,
          currency: "USD",
        }));
        const auction = multiAuction({ getFloor });
        onAuctionInitEvent(auction);
        const targeting = getTargetingData([code], {}, {}, auction);

        expect(getFloor.callCount).to.equal(3);
        const calls = getFloor.getCalls().map((call) => call.args[0]);
        expect(calls).to.deep.include({ mediaType: "banner", size: [300, 250] });
        expect(calls).to.deep.include({ mediaType: "banner", size: [728, 90] });
        expect(calls).to.deep.include({ mediaType: "video", size: [640, 480] });
        expect(__testing__.getFloorStates()[code].banner.value).to.equal(2);
        expect(__testing__.getFloorStates()[code].video.value).to.equal(4);
        expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
          mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
        );
        expect(targeting[code][`${PREBID_FLOORED_GAM_KEY_NAME}_video`]).to.equal(
          mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
        );
        expect(Object.keys(targeting[code])).to.have.members([
          PREBID_FLOORED_GAM_KEY_NAME,
          FLOORS_COHORT_KEY,
          EXTERNAL_SIGNAL_KEY,
          MILE_AD_TYPE_KEY,
          `${PREBID_FLOORED_GAM_KEY_NAME}_video`,
          `${FLOORS_COHORT_KEY}_video`,
          `${EXTERNAL_SIGNAL_KEY}_video`,
          `${MILE_AD_TYPE_KEY}_video`,
        ]);
        expect(auction.adUnits[0].ortb2Imp.ext.data.mile).to.deep.equal(targeting[code]);
      });

      it("can floor banner while video is zero", function () {
        configure();
        const getFloor = sandbox.stub().callsFake(({ mediaType }) => ({
          floor: mediaType === "video" ? 0 : 1.5,
          currency: "USD",
        }));
        const auction = multiAuction({ getFloor });
        onAuctionInitEvent(auction);
        const targeting = getTargetingData([code], {}, {}, auction);
        expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
          mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
        );
        expect(targeting[code][`${PREBID_FLOORED_GAM_KEY_NAME}_video`]).to.equal(
          mileFloorsValue(PREBID_FLOORED_GAM_VALUE_ZERO, true),
        );
      });

      it("marks every format non-empty when any bid is received", function () {
        configure();
        const auction = multiAuction({
          getFloor: flooredGetFloor(1.5),
          bidsReceived: [{ adUnitCode: code }],
        });
        onAuctionInitEvent(auction);
        const targeting = getTargetingData([code], {}, {}, auction);
        const expected = mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true);
        expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(expected);
        expect(targeting[code][`${PREBID_FLOORED_GAM_KEY_NAME}_video`]).to.equal(expected);
      });

      it("shares refreshCount across formats and increments both on the next auction", function () {
        configure();
        const first = multiAuction({ auctionId: "multi-r0" });
        onAuctionInitEvent(first);
        expect(__testing__.getFloorStates()[code].banner.refreshCount).to.equal(0);
        expect(__testing__.getFloorStates()[code].video.refreshCount).to.equal(0);

        const second = multiAuction({ auctionId: "multi-r1" });
        onAuctionInitEvent(second);
        const targeting = getTargetingData([code], {}, {}, second);
        expect(__testing__.getFloorStates()[code].banner.refreshCount).to.equal(1);
        expect(__testing__.getFloorStates()[code].video.refreshCount).to.equal(1);
        expect(targeting[code][MILE_AD_TYPE_KEY]).to.equal("r-1");
        expect(targeting[code][`${MILE_AD_TYPE_KEY}_video`]).to.equal("r-1");
      });

      it("marks both formats skipped and does not call getFloor", function () {
        configure();
        const getFloor = sandbox.stub().returns({ floor: 1.5, currency: "USD" });
        const auction = multiAuction({
          getFloor,
          bid: floorBid({ skipped: true, fetchStatus: "success" }),
        });
        onAuctionInitEvent(auction);
        const targeting = getTargetingData([code], {}, {}, auction);
        expect(getFloor.called).to.equal(false);
        const expected = mileFloorsValue(PREBID_FLOORED_GAM_VALUE_SKIPPED, true);
        expect(targeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(expected);
        expect(targeting[code][`${PREBID_FLOORED_GAM_KEY_NAME}_video`]).to.equal(expected);
      });
    });

    describe("media types across refreshes", function () {
      const code = "div-1";

      function auctionFor(mediaTypes, auctionId) {
        return auctionFromUnits(
          [makeUnit({ code, mediaTypes, getFloor: flooredGetFloor(1.5) })],
          { auctionId },
        );
      }

      function expectOnlyUnsuffixed(targeting, adType) {
        expect(Object.keys(targeting)).to.have.members([
          PREBID_FLOORED_GAM_KEY_NAME,
          FLOORS_COHORT_KEY,
          EXTERNAL_SIGNAL_KEY,
          MILE_AD_TYPE_KEY,
        ]);
        expect(targeting[MILE_AD_TYPE_KEY]).to.equal(adType);
        expect(Object.keys(targeting).some((key) => key.endsWith("_video"))).to.equal(false);
      }

      it("drops a removed format before writing key-value pairs", function () {
        configure();
        const bannerOnly = { banner: { sizes: [[300, 250]] } };
        const bannerAndVideo = {
          banner: { sizes: [[300, 250]] },
          video: { playerSize: [640, 480] },
        };

        const first = auctionFor(bannerOnly, "refresh-fi");
        onAuctionInitEvent(first);
        expect(__testing__.getFloorStates()[code].banner.refreshCount).to.equal(0);
        expect(__testing__.getFloorStates()[code].video).to.equal(undefined);
        const firstTargeting = getTargetingData([code], {}, {}, first);
        expectOnlyUnsuffixed(firstTargeting[code], "fi");
        expect(first.adUnits[0].ortb2Imp.ext.data.mile).to.deep.equal(firstTargeting[code]);

        const second = auctionFor(bannerAndVideo, "refresh-r1");
        onAuctionInitEvent(second);
        expect(__testing__.getFloorStates()[code].banner.refreshCount).to.equal(1);
        expect(__testing__.getFloorStates()[code].video.refreshCount).to.equal(1);
        const secondTargeting = getTargetingData([code], {}, {}, second);
        expect(secondTargeting[code][MILE_AD_TYPE_KEY]).to.equal("r-1");
        expect(secondTargeting[code][`${MILE_AD_TYPE_KEY}_video`]).to.equal("r-1");
        expect(secondTargeting[code][PREBID_FLOORED_GAM_KEY_NAME]).to.equal(
          mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
        );
        expect(secondTargeting[code][`${PREBID_FLOORED_GAM_KEY_NAME}_video`]).to.equal(
          mileFloorsValue(PREBID_FLOORED_GAM_VALUE_FLOORED, true),
        );
        expect(second.adUnits[0].ortb2Imp.ext.data.mile).to.deep.equal(secondTargeting[code]);

        const third = auctionFor(bannerOnly, "refresh-r2");
        onAuctionInitEvent(third);
        expect(__testing__.getFloorStates()[code].banner.refreshCount).to.equal(2);
        expect(__testing__.getFloorStates()[code].video).to.equal(undefined);
        const thirdTargeting = getTargetingData([code], {}, {}, third);
        expectOnlyUnsuffixed(thirdTargeting[code], "r-2");
        expect(third.adUnits[0].ortb2Imp.ext.data.mile).to.deep.equal(thirdTargeting[code]);
      });
    });
  });
});
