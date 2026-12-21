import type { MarketDataProviderId } from '@/types/market';
import type { MarketDataProvider } from './types';
import { syntheticProvider } from './synthetic';
import { yahooProvider } from './yahoo';
import { twelveDataProvider } from './twelvedata';
import { finnhubProvider } from './finnhub';
import { polygonProvider } from './polygon';
import { alphaVantageProvider } from './alphavantage';
import { mt5GatewayProvider } from './mt5gateway';

export const PROVIDERS: Record<MarketDataProviderId, MarketDataProvider> = {
  mt5gateway: mt5GatewayProvider,
  twelvedata: twelveDataProvider,
  finnhub: finnhubProvider,
  polygon: polygonProvider,
  alphavantage: alphaVantageProvider,
  yahoo: yahooProvider,
  synthetic: syntheticProvider,
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as MarketDataProviderId[];

export * from './types';
