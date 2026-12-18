---
layout: bidder
title: Metron
description: Prebid Metron Bidder Adapter
biddercode: metron
pbjs: true
pbs: false
media_types: banner, video, native, audio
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

The request keeps every first-party field already on `bidderRequest.ortb2` and each bid's `ortb2Imp`: currency, seats, blocked categories and apps, supply chain, deals, floors, GPID, user ids, consent (TCF EU, US Privacy, GPP, COPPA, DSA), and the ad unit's banner, video, native, and audio objects. A publisher value is left as it is. OpenRTB 2.6 copies are added when only the Prebid extension is present (`source.schain`, `user.eids`, `regs.gdpr`, `regs.us_privacy`, `regs.gpp`).

Banner, video, native, and audio are sent together when the ad unit declares more than one. Video parameters are read from `mediaTypes.video`. Audio parameters are read from `mediaTypes.audio`.

When the browser can supply them, and the publisher has not already set them, the adapter also adds `imp.displaymanager`, slot counters, the GPT slot path, one viewability metric, page detail (title, description, and Open Graph), device pixel ratio, connection, timezone, visibility, and webdriver. The referrer chain is sent once, on `site.ext.frames`. `tmax` is the auction time still remaining. IP address, precise location, GPT targeting, `pbadslot`, and `user.buyeruid` are not created here.

Instream bids return VAST XML in `adm` and, when the seat bid includes `nurl`, a VAST URL. A video seat bid uses OpenRTB `mtype` `2`. Outstream playback uses the renderer on the ad unit.

Metron reuses GVL ID 1464. With Prebid's default TCF control, the bid request and device storage are allowed when GDPR applies and vendor 1464 has a legal basis. GDPR, US Privacy, GPP, and COPPA on the bidder request are forwarded. There is no user sync.

### Device storage

The adapter stores one identifier, `metron_uid`, on the publisher's origin: a first-party cookie (1 year, `SameSite=Lax`) and the same value in `localStorage`. It is written once, when storage is allowed, no value is already stored, and both `transmitEids` and `transmitUfpd` are allowed for `metron`. Later requests read that value and send it as `user.ext.metronId`, which is the stored user id and not the site id in `ext.metron.siteId`. A stored value replaces a publisher `user.ext.metronId`. It is not shared across sites.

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

### Test Parameters — Video

`mediaTypes.video` must include `context`, `playerSize`, and `mimes`. Other OpenRTB video fields on the ad unit (`protocols`, `api`, `plcmt`, `pos`, durations, skip) are forwarded on `imp.video`.

```javascript
var adUnits = [{
  code: 'test-video',
  mediaTypes: {
    video: {
      context: 'instream',
      playerSize: [640, 480],
      mimes: ['video/mp4'],
      protocols: [2, 3, 5, 6],
      api: [1, 2],
      plcmt: 1,
      pos: 1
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

### Test Parameters — Native

```javascript
var adUnits = [{
  code: 'test-native',
  mediaTypes: {
    native: {
      title: { required: true, len: 80 },
      image: { required: true, sizes: [150, 50] },
      sponsoredBy: { required: true }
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

### Test Parameters — Audio

```javascript
var adUnits = [{
  code: 'test-audio',
  mediaTypes: {
    audio: {
      mimes: ['audio/mp4']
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
