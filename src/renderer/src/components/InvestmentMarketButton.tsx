import { Button, Text } from '@mantine/core';
import { useState } from 'react';
import { useSessionStore } from '../store/useSessionStore';
import { getDeviceMarketPrice } from '../utils/itemIcons';
import { investmentMarketFields } from '../utils/investmentMarket';
import { flushSessionInputDrafts } from '../utils/sessionInputDrafts';

export function InvestmentMarketButton({league}: { league: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  async function fill() {
    flushSessionInputDrafts();
    const before = useSessionStore.getState();
    const fields = investmentMarketFields(before.settings, before.maps);
    if (!fields.length) { setResult('No empty prices to fill.'); return; }
    setBusy(true);
    try {
      const quotes = await Promise.all(fields.map(f => getDeviceMarketPrice(league, f.name, f.type).catch(() => undefined)));
      const current = useSessionStore.getState();
      if (current.sessionNonce !== before.sessionNonce || current.settings !== before.settings || current.maps !== before.maps) {
        setResult('Setup changed. Use market prices again.'); return;
      }
      const next = {...current.settings};
      const missing = new Set<string>();
      let filled = 0;
      fields.forEach((f,i) => {
        const price = quotes[i];
        if (price === undefined) {missing.add(f.name); return;}
        f.fill(next,price);
        filled++;
      });
      if (filled) useSessionStore.setState({settings:next});
      setResult([filled ? 'Filled '+filled+(filled===1?' price.':' prices.') : '', missing.size ? 'No quote for '+[...missing].join(', ')+'.' : ''].filter(Boolean).join(' '));
    } finally {setBusy(false);}
  }
  return <><Button size="compact-xs" variant="default" loading={busy} onClick={() => void fill()}>Use market prices</Button>
    {result && <Text className="investment-market-result" role="status" size="xs" c="dimmed">{result}</Text>}</>;
}
