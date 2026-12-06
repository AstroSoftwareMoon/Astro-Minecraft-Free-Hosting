// Optional built-in relay: when Astro runs on a VPS it can also act as the relay for home PCs.
import { getConfig } from '../config.js';
import { Relay } from './tunnel/relay.js';

class RelayService {
  constructor() { this.relay = null; this.error = null; }

  async apply() {
    const cfg = getConfig().relayServer;
    if (this.relay) { await this.relay.stop().catch(() => {}); this.relay = null; }
    this.error = null;
    if (!cfg?.enabled) return;
    try {
      this.relay = new Relay({ token: cfg.token, controlPort: cfg.controlPort || 7000, ports: cfg.ports || '25565-25665', log: (m) => console.log(m) });
      await this.relay.start();
    } catch (e) {
      this.error = e.message;
      this.relay = null;
    }
  }

  status() {
    const cfg = getConfig().relayServer || {};
    return { enabled: !!cfg.enabled, running: !!this.relay, error: this.error, ...(this.relay ? this.relay.status() : {}) };
  }

  async stop() { await this.relay?.stop().catch(() => {}); }
}

export const relayService = new RelayService();
