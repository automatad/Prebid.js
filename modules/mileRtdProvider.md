# Mile RTD Provider

## Overview

The `mile` RTD provider is gated by `params.products`. Each product has its own config object.

- `pbFloors`: records Prebid floors cohort, status, and refresh count, then writes GAM key-values onto `adserverTargeting` and `ortb2Imp.ext.data.mile`.
- `adxFloors`: computes per-slot targeting through a runtime engine and sets `mile_rtd`.

An empty or missing `products` list runs neither path. Both products can be present.

## pbFloors

Written on auction end:

- `mile_floors`: `{floored|skipped|zero}_{pb_empty_auc_true|pb_empty_auc_false}`. Omitted when status was never determined.
- `flooring_cohorts`: cohort from the first bid's `floorData` and `pbFloors.externalSignal`.
- `external_signal`: `mile_cohort` when `externalSignal` is true (the default when the field is missing), `other_cohort` when it is false.
- `mile_ad_type`: `fi`, `r-1`..`r-3`, or `r-4` from refresh count.

Floor state is stored per media type. A single-format unit writes the keys above with no suffix. On a multiformat unit, banner keeps those names and each other format adds a suffix: `mile_floors_video`, `flooring_cohorts_video`, `external_signal_video`, `mile_ad_type_video` (and `_native` / `_audio` the same way). Any bid for the unit marks every format `pb_empty_auc_false`. A refresh increments every format still on the unit together. Formats removed from the unit are dropped after that count is read, so the next auction does not write their keys.

`pbFloors.key` is `adunitcode` (default) or `gpid`. It decides the ad unit id floor state is stored under. Writes always land on the Prebid ad unit being processed. `getTargetingData` returns a map keyed by `adUnit.code`.

When `key` is `gpid`, state is stored under `ortb2Imp.ext.gpid`, then `ortb2Imp.ext.data.pbadslot`. The unit is skipped when both are missing.

## adxFloors

Targeting is applied during `onAuctionInitEvent` and `onBidResponseEvent`. The runtime engine returns a map keyed by ad unit identifier, and each resolved slot gets `mile_rtd`.

## Configuration

```js
pbjs.setConfig({
  realTimeData: {
    dataProviders: [
      {
        name: "mile",
        waitForIt: false,
        params: {
          products: ["pbFloors", "adxFloors"],
          pbFloors: {
            key: "adunitcode", // or "gpid"
            externalSignal: true, // optional, default true
          },
          adxFloors: {
            runtimeScriptUrl: "https://cdn.example.com/mile-rtd-runtime.js",
            runtimeGlobalName: "mileRtdRuntime", // optional, default shown
          },
        },
      },
    ],
  },
});
```

### Params

- `products`: array of `'pbFloors' | 'adxFloors'`.
- `pbFloors.key`: `adunitcode` or `gpid`. Default `adunitcode`.
- `pbFloors.externalSignal`: optional boolean. Missing means true.
- `adxFloors.runtimeScriptUrl`: URL of runtime script to load.
- `adxFloors.runtimeGlobalName`: global object name exposing `getMileTargetingByAdUnit`; defaults to `mileRtdRuntime`.
