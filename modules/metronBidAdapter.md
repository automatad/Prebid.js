---
layout: bidder
title: Metron
description: Prebid Metron Bidder Adapter
biddercode: metron
pbjs: true
pbs: false
media_types: banner
gvl_id: 1464
gdpr_supported: true
tcfeu_supported: true
usp_supported: true
gpp_supported: true
schain_supported: true
coppa_supported: true
userId: all
floors_supported: true
safeframes_ok: true
---

### Overview

```
Module Name: Metron Bid Adapter
Module Type: Bidder Adapter
Maintainer: bidder@metron.exchange
```

### Description

Metron ([metron.exchange](https://metron.exchange)) forwards one OpenRTB 2.6 request per auction to `https://bid.mtrnx.com/v1/request`. The body is `text/plain`. Contact [bidder@metron.exchange](mailto:bidder@metron.exchange).

The request keeps every first-party field already on `bidderRequest.ortb2` and each bid's `ortb2Imp`: currency, seats, blocked categories and apps, supply chain, deals, floors, GPID, user ids, consent (TCF EU, US Privacy, GPP, COPPA, DSA), and the ad unit's banner object. A publisher value is left as it is. OpenRTB 2.6 copies are added when only the Prebid extension is present (`source.schain`, `user.eids`, `user.consent`, `regs.gdpr`, `regs.us_privacy`, `regs.gpp`). Banner is the only declared format.

When the browser can supply them, and the publisher has not already set them, the adapter also adds `imp.displaymanager`, slot counters, the GPT slot path, one viewability metric, page detail (title, description, and Open Graph), device pixel ratio, connection, timezone, visibility, and webdriver. The referrer chain is sent once, on `site.ext.frames`. `tmax` is the auction time still remaining, and `ext.metron.tmaxmax` is the original timeout. `cur` defaults to USD. IP address, precise location, GPT targeting, `pbadslot`, and `user.buyeruid` are not created here.

Metron reuses GVL ID 1464. With Prebid's default TCF control, the bid request and device storage are allowed when GDPR applies and vendor 1464 has a legal basis. GDPR, US Privacy, GPP, and COPPA on the bidder request are forwarded. There is no user sync.

### Device storage

The adapter stores one identifier, `metron_uid`, on the publisher's origin: a first-party cookie (1 year, `SameSite=Lax`) and the same value in `localStorage`. It is written once, when storage is allowed, no value is already stored, and both `transmitEids` and `transmitUfpd` are allowed for `metron`. Later requests read that value and send it as `user.ext.metron.uid`. It does not replace a publisher value at `user.ext.metronId`. The site id stays `ext.metron.siteId`. It is not shared across sites.

If device storage is restricted, allow it for this bidder:

```javascript
pbjs.bidderSettings = {
  metron: {
    storageAllowed: true
  }
};
```

The key is disclosed in `metadata/disclosures/modules/metronBidAdapterDisclosure.json`.

### Bid Params

{: .table .table-bordered .table-striped }
| Name | Scope | Description | Example | Type |
|---|---|---|---|---|
| `siteId` | required | Metron site id. Sent as `ext.metron.siteId`. Also used as `site.publisher.id` (or `app` / `dooh` publisher.id) when first-party data has none. | `'m-1'` | `string` |
| `placementId` | optional | Metron placement id. Sent as `imp.ext.placementId`. Also used as `imp.tagid` when the impression has none. | `'pl-1'` | `string` |

### Test Parameters — Banner

```javascript
var adUnits = [{
  code: 'test-banner',
  mediaTypes: {
    banner: {
      sizes: [[300, 250]]
    }
  },
  bids: [{
    bidder: 'metron',
    params: {
      siteId: 'm-1',
      placementId: 'pl-1'
    }
  }]
}];
```
