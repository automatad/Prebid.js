export type AutomatadAnalyticsKey = 'adunitcode' | 'gpid';

export interface AutomatadAnalyticsAdapterOptions {
  /**
   * Lookup key shared with the mile RTD provider's `pbFloors.key`.
   * Anything other than `'gpid'` is stored as `'adunitcode'`.
   */
  key?: AutomatadAnalyticsKey;
}

export interface MileAnalyticsBridgeConfig {
  key: AutomatadAnalyticsKey;
  prebid: {
    version: string | undefined;
    globalName: string;
    global: unknown;
  };
  storage: {
    deviceAccess: boolean | undefined;
    accessDevice: boolean;
  };
  consent: {
    reportAnalytics: boolean;
    gdpr: unknown;
    usp: unknown;
    gpp: unknown;
    purpose1: boolean | undefined;
    purpose7: boolean | undefined;
  };
}

declare module '../libraries/analyticsAdapter/AnalyticsAdapter' {
  interface AnalyticsProviderConfig {
    automatadAnalytics: {
      options: AutomatadAnalyticsAdapterOptions
    }
  }
}
