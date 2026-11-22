
# Overview

Module Name: Automatad Analytics Adapter
Module Type: Analytics Adapter
Maintainer: tech@automatad.com

# Description

Analytics adapter for automatad.com. Contact tech@automatad.com for information.

`enableAnalytics` publishes `window.mileAnalyticsBridge.config` for the Mile analytics SDK. The adapter's GVL id is 1464. The only adapter option is `key`, which is the same value passed to the mile RTD provider as `pbFloors.key`.

# Test Parameters

```
{
  provider: 'automatadAnalytics',
  options: {
    key: 'adunitcode'
  }
}

```
