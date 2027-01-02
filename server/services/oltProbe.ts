import dgram from 'dgram';
import net from 'net';

export interface LiveOltOnu {
  ponPort: number;
  portLabel: string;
  onuId: number;
  name: string;
  macAddress: string;
  status: 'online' | 'offline';
  rxDbm: number | null;
}

export interface LivePonPortSummary {
  id: string;
  oltId: string;
  oltName: string;
  tech: string;
  ponPort: number;
  portLabel: string;
  onuOnline: number;
  onuTotal: number;
  avgRxDbm: number | null;
  worstRxDbm: number | null;
  condition: 'normal' | 'warning' | 'los';
  note: string;
}

export interface LiveOltStatus {
  id: string;
  name: string;
  vendor: string;
  host: string;
  webPort: number;
  snmpPort: number;
  enabled: boolean;
  reachable: boolean;
  webPortOpen: boolean;
  snmpOk: boolean;
  latencyMs: number;
  sysName: string;
  sysDescr: string;
  uptime: string;
  error: string;
  ponPorts?: LivePonPortSummary[];
  onus?: LiveOltOnu[];
  onuNote?: string;
}

export interface OltProbeTarget {
  id: string;
  name: string;
  vendor: string;
  host: string;
  webPort: number;
  snmpPort: number;
  enabled: boolean;
}

function encodeLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function tlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content]);
}

function encodeInteger(value: number): Buffer {
  let v = value | 0;
  const bytes: number[] = [];
  if (v === 0) {
    bytes.push(0);
  } else {
    while (v !== 0 && v !== -1) {
      bytes.unshift(v & 0xff);
      v >>= 8;
    }
    if (value >= 0 && bytes[0] & 0x80) bytes.unshift(0);
    if (value < 0 && !(bytes[0] & 0x80)) bytes.unshift(0xff);
  }
  return tlv(0x02, Buffer.from(bytes));
}

function encodeOctetString(text: string): Buffer {
  return tlv(0x04, Buffer.from(text, 'utf8'));
}

function encodeOid(oid: string): Buffer {
  const parts = oid
    .split('.')
    .map((p) => Number(p))
    .filter((n) => Number.isInteger(n) && n >= 0);
  if (parts.length < 2) return tlv(0x06, Buffer.alloc(0));
  const out: number[] = [40 * parts[0] + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i];
    if (val === 0) {
      out.push(0);
      continue;
    }
    const enc: number[] = [];
    enc.unshift(val & 0x7f);
    val = Math.floor(val / 128);
    while (val > 0) {
      enc.unshift((val & 0x7f) | 0x80);
      val = Math.floor(val / 128);
    }
    out.push(...enc);
  }
  return tlv(0x06, Buffer.from(out));
}

function buildSnmpGetPacket(community: string, requestId: number, oids: string[]): Buffer {
  const varBinds = oids.map((oid) => tlv(0x30, Buffer.concat([encodeOid(oid), Buffer.from([0x05, 0x00])])));
  const varBindList = tlv(0x30, Buffer.concat(varBinds));
  const pdu = tlv(
    0xa0, // GetRequest-PDU
    Buffer.concat([encodeInteger(requestId), encodeInteger(0), encodeInteger(0), varBindList]),
  );
  return tlv(0x30, Buffer.concat([encodeInteger(1), encodeOctetString(community), pdu]));
}

interface BerNode {
  tag: number;
  value: Buffer;
  nextOffset: number;
}

function readBer(buf: Buffer, offset: number): BerNode | null {
  if (offset + 2 > buf.length) return null;
  const tag = buf[offset];
  let lenByte = buf[offset + 1];
  let cursor = offset + 2;
  let length = 0;

  if (lenByte < 0x80) {
    length = lenByte;
  } else {
    const numBytes = lenByte & 0x7f;
    if (numBytes === 0 || numBytes > 4 || cursor + numBytes > buf.length) return null;
    for (let i = 0; i < numBytes; i++) {
      length = (length << 8) | buf[cursor + i];
    }
    cursor += numBytes;
  }

  if (cursor + length > buf.length) return null;
  return {
    tag,
    value: buf.subarray(cursor, cursor + length),
    nextOffset: cursor + length,
  };
}

function decodeOid(val: Buffer): string {
  if (val.length === 0) return '';
  const first = val[0];
  const parts: number[] = [Math.floor(first / 40), first % 40];
  let current = 0;
  let inMulti = false;
  for (let i = 1; i < val.length; i++) {
    const b = val[i];
    current = current * 128 + (b & 0x7f);
    if (b & 0x80) {
      inMulti = true;
    } else {
      parts.push(current);
      current = 0;
      inMulti = false;
    }
  }
  if (inMulti) return parts.join('.');
  return parts.join('.');
}

function decodeUnsignedInt(val: Buffer): number {
  let num = 0;
  for (let i = 0; i < val.length; i++) {
    num = num * 256 + val[i];
  }
  return num;
}

function formatTimeticks(ticks: number): string {
  const totalSec = Math.floor(ticks / 100);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}h ${hours}j ${minutes}m`;
  if (hours > 0) return `${hours}j ${minutes}m`;
  return `${minutes}m`;
}

function sanitizeText(raw: string, maxLen = 120): string {
  return raw.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function tcpProbe(host: string, port: number, timeoutMs = 2500): Promise<{ ok: boolean; latencyMs: number; error: string }> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const socket = new net.Socket();

    const finish = (ok: boolean, error: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, latencyMs: Math.max(1, Date.now() - startedAt), error });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true, ''));
    socket.once('timeout', () => finish(false, `Timeout port ${port}`));
    socket.once('error', (err) => finish(false, err?.message || `Gagal ke port ${port}`));

    try {
      socket.connect(port, host);
    } catch (err: any) {
      finish(false, err?.message || 'Koneksi gagal');
    }
  });
}

const OID_SYS_DESCR = '1.3.6.1.2.1.1.1.0';
const OID_SYS_UPTIME = '1.3.6.1.2.1.1.3.0';
const OID_SYS_NAME = '1.3.6.1.2.1.1.5.0';

export function snmpV2cGetSystemInfo(
  host: string,
  port: number,
  community: string,
  timeoutMs = 2500,
): Promise<{ ok: boolean; latencyMs: number; sysDescr: string; sysUpTime: string; sysName: string; error: string }> {
  const attempt = () =>
    snmpV2cGetSystemInfoOnce(host, port, community, timeoutMs);
  return attempt().then((first) => {
    if (first.ok || !community) return first;
    return attempt();
  });
}

function snmpV2cGetSystemInfoOnce(
  host: string,
  port: number,
  community: string,
  timeoutMs = 2500,
): Promise<{ ok: boolean; latencyMs: number; sysDescr: string; sysUpTime: string; sysName: string; error: string }> {
  return new Promise((resolve) => {
    if (!community) {
      resolve({ ok: false, latencyMs: 0, sysDescr: '', sysUpTime: '', sysName: '', error: 'Community SNMP belum diisi' });
      return;
    }

    const startedAt = Date.now();
    const requestId = Math.floor(Math.random() * 0x3fffffff) + 1;
    const family = net.isIPv6(host) ? 'udp6' : 'udp4';
    const socket = dgram.createSocket(family);
    let settled = false;

    const finish = (res: { ok: boolean; sysDescr?: string; sysUpTime?: string; sysName?: string; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore close error
      }
      resolve({
        ok: res.ok,
        latencyMs: Math.max(1, Date.now() - startedAt),
        sysDescr: res.sysDescr || '',
        sysUpTime: res.sysUpTime || '',
        sysName: res.sysName || '',
        error: res.error || '',
      });
    };

    const timer = setTimeout(() => finish({ ok: false, error: 'SNMP timeout' }), timeoutMs);

    socket.once('error', (err) => {
      finish({ ok: false, error: err?.message || 'SNMP socket error' });
    });

    socket.once('message', (msg) => {
      try {
        const outer = readBer(msg, 0);
        if (!outer || outer.tag !== 0x30) {
          finish({ ok: false, error: 'Respon SNMP tidak valid' });
          return;
        }
        const ver = readBer(outer.value, 0);
        if (!ver) return finish({ ok: false, error: 'Respon SNMP terpotong' });
        const comm = readBer(outer.value, ver.nextOffset);
        if (!comm) return finish({ ok: false, error: 'Respon SNMP terpotong' });
        const pdu = readBer(outer.value, comm.nextOffset);
        if (!pdu || pdu.tag !== 0xa2) {
          finish({ ok: false, error: 'Respon bukan SNMP GetResponse' });
          return;
        }
        const reqNode = readBer(pdu.value, 0);
        if (!reqNode) return finish({ ok: false, error: 'SNMP PDU tidak valid' });
        const errStatus = readBer(pdu.value, reqNode.nextOffset);
        if (!errStatus) return finish({ ok: false, error: 'SNMP PDU tidak valid' });
        const errCode = errStatus.value[0] || 0;
        if (errCode !== 0) {
          finish({ ok: false, error: `SNMP error code ${errCode}` });
          return;
        }
        const errIndex = readBer(pdu.value, errStatus.nextOffset);
        if (!errIndex) return finish({ ok: false, error: 'SNMP PDU tidak valid' });
        const vbList = readBer(pdu.value, errIndex.nextOffset);
        if (!vbList || vbList.tag !== 0x30) return finish({ ok: false, error: 'SNMP VarBind tidak valid' });

        let sysDescr = '';
        let sysUpTime = '';
        let sysName = '';

        let pos = 0;
        while (pos < vbList.value.length) {
          const vb = readBer(vbList.value, pos);
          if (!vb || vb.tag !== 0x30) break;
          pos = vb.nextOffset;
          const oidNode = readBer(vb.value, 0);
          if (!oidNode || oidNode.tag !== 0x06) continue;
          const valNode = readBer(vb.value, oidNode.nextOffset);
          if (!valNode) continue;

          const oid = decodeOid(oidNode.value);
          if (oid === OID_SYS_DESCR && valNode.tag === 0x04) {
            sysDescr = sanitizeText(valNode.value.toString('utf8'), 120);
          } else if (oid === OID_SYS_NAME && valNode.tag === 0x04) {
            sysName = sanitizeText(valNode.value.toString('utf8'), 80);
          } else if (oid === OID_SYS_UPTIME && (valNode.tag === 0x43 || valNode.tag === 0x02)) {
            sysUpTime = formatTimeticks(decodeUnsignedInt(valNode.value));
          }
        }

        finish({ ok: true, sysDescr, sysUpTime, sysName });
      } catch (err: any) {
        finish({ ok: false, error: err?.message || 'Gagal membaca respon SNMP' });
      }
    });

    try {
      const packet = buildSnmpGetPacket(community, requestId, [OID_SYS_DESCR, OID_SYS_UPTIME, OID_SYS_NAME]);
      socket.send(packet, port, host, (err) => {
        if (err) finish({ ok: false, error: err.message || 'Gagal mengirim paket SNMP' });
      });
    } catch (err: any) {
      finish({ ok: false, error: err?.message || 'Gagal membentuk paket SNMP' });
    }
  });
}

export async function probeOltDevice(target: OltProbeTarget, snmpCommunity: string): Promise<LiveOltStatus> {
  if (!target.enabled) {
    return {
      ...target,
      reachable: false,
      webPortOpen: false,
      snmpOk: false,
      latencyMs: 0,
      sysName: '',
      sysDescr: '',
      uptime: '—',
      error: 'Belum diaktifkan',
    };
  }

  const [tcp, snmp] = await Promise.all([
    tcpProbe(target.host, target.webPort, 2500),
    snmpCommunity
      ? snmpV2cGetSystemInfo(target.host, target.snmpPort, snmpCommunity, 2500)
      : Promise.resolve({ ok: false, latencyMs: 0, sysDescr: '', sysUpTime: '', sysName: '', error: '' }),
  ]);

  const reachable = tcp.ok || snmp.ok;
  const latencyMs = snmp.ok ? snmp.latencyMs : tcp.ok ? tcp.latencyMs : 0;
  const errors: string[] = [];
  if (!tcp.ok && tcp.error) errors.push(`Web:${target.webPort} ${tcp.error}`);
  if (snmpCommunity && !snmp.ok && snmp.error) errors.push(`SNMP:${target.snmpPort} ${snmp.error}`);

  return {
    id: target.id,
    name: target.name,
    vendor: target.vendor,
    host: target.host,
    webPort: target.webPort,
    snmpPort: target.snmpPort,
    enabled: target.enabled,
    reachable,
    webPortOpen: tcp.ok,
    snmpOk: snmp.ok,
    latencyMs,
    sysName: snmp.sysName,
    sysDescr: snmp.sysDescr,
    uptime: snmp.sysUpTime || '—',
    error: reachable ? '' : errors.join(' · ') || 'Tidak terjangkau',
  };
}

function buildSnmpGetNextPacket(community: string, requestId: number, oid: string): Buffer {
  const varBind = tlv(0x30, Buffer.concat([encodeOid(oid), Buffer.from([0x05, 0x00])]));
  const varBindList = tlv(0x30, varBind);
  const pdu = tlv(
    0xa1, // GetNextRequest-PDU
    Buffer.concat([encodeInteger(requestId), encodeInteger(0), encodeInteger(0), varBindList]),
  );
  return tlv(0x30, Buffer.concat([encodeInteger(1), encodeOctetString(community), pdu]));
}

function decodeSignedInt(val: Buffer): number {
  if (val.length === 0) return 0;
  let num = val[0] & 0x80 ? -1 : 0;
  for (let i = 0; i < val.length; i++) {
    num = num * 256 + val[i];
  }
  return num;
}

function formatMacBytes(buf: Buffer): string {
  if (buf.length === 6) {
    return Array.from(buf)
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(':');
  }
  const txt = buf.toString('utf8').trim();
  if (/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(txt)) {
    return txt.replace(/-/g, ':').toUpperCase();
  }
  if (/^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/i.test(txt)) {
    const hex = txt.replace(/\./g, '').toUpperCase();
    return hex.match(/.{2}/g)?.join(':') || txt;
  }
  if (/^[0-9a-f]{12}$/i.test(txt)) {
    return txt.toUpperCase().match(/.{2}/g)?.join(':') || txt.toUpperCase();
  }
  return '';
}

function parseOpticalDbm(tag: number, val: Buffer): number | null {
  if (tag === 0x04) {
    const txt = val.toString('utf8').trim();
    if (!txt || /(-inf|n\/?a|--)/i.test(txt)) return null;
    // VSOL V1600D commonly returns strings like "0.0217 mW (-16.6354 dbm)"
    const dbmMatch = txt.match(/(-?\d+(?:\.\d+)?)\s*d?bm/i);
    if (dbmMatch) {
      const n = Number(dbmMatch[1]);
      if (!Number.isFinite(n) || n > 10 || n < -60 || n === 0) return null;
      return Number(n.toFixed(2));
    }
    const mwMatch = txt.match(/^(\d+(?:\.\d+)?)\s*mw/i);
    if (mwMatch) {
      const mw = Number(mwMatch[1]);
      if (Number.isFinite(mw) && mw > 0 && mw < 10) {
        const dbm = 10 * Math.log10(mw);
        if (dbm >= -60 && dbm <= 10) return Number(dbm.toFixed(2));
      }
      return null;
    }
    const m = txt.match(/-?\d+(?:\.\d+)?/);
    if (!m) return null;
    const n = Number(m[0]);
    if (!Number.isFinite(n) || n > 10 || n < -60 || n === 0) return null;
    return Number(n.toFixed(2));
  }
  if (tag === 0x02 || tag === 0x42 || tag === 0x41) {
    const raw = tag === 0x02 ? decodeSignedInt(val) : decodeUnsignedInt(val);
    if (!Number.isFinite(raw) || raw === 0 || raw === -65535 || raw === 65535) return null;
    if (raw <= -500 && raw >= -5000) return Number((raw / 100).toFixed(2));
    if (raw <= -50 && raw >= -500) return Number((raw / 10).toFixed(2));
    if (raw >= -50 && raw <= 10) return Number(raw.toFixed(2));
  }
  return null;
}

interface SnmpWalkEntry {
  oid: string;
  tag: number;
  value: Buffer;
}

export async function snmpV2cWalk(
  host: string,
  port: number,
  community: string,
  rootOid: string,
  timeoutMs = 1800,
  maxRows = 500,
): Promise<SnmpWalkEntry[]> {
  if (!community) return [];
  const entries: SnmpWalkEntry[] = [];
  const prefix = `${rootOid}.`;
  let currentOid = rootOid;
  let requestId = Math.floor(Math.random() * 0x2fffffff) + 1;
  const family = net.isIPv6(host) ? 'udp6' : 'udp4';
  const socket = dgram.createSocket(family);

  try {
    const sendGetNext = (oid: string): Promise<SnmpWalkEntry | null> =>
      new Promise((resolve) => {
        let settled = false;
        const done = (row: SnmpWalkEntry | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          socket.removeListener('message', onMsg);
          socket.removeListener('error', onErr);
          resolve(row);
        };
        const onErr = () => done(null);
        const onMsg = (msg: Buffer) => {
          try {
            const outer = readBer(msg, 0);
            if (!outer || outer.tag !== 0x30) return done(null);
            const ver = readBer(outer.value, 0);
            const comm = ver ? readBer(outer.value, ver.nextOffset) : null;
            const pdu = comm ? readBer(outer.value, comm.nextOffset) : null;
            if (!pdu || pdu.tag !== 0xa2) return done(null);
            const reqNode = readBer(pdu.value, 0);
            const errStatus = reqNode ? readBer(pdu.value, reqNode.nextOffset) : null;
            const errIndex = errStatus ? readBer(pdu.value, errStatus.nextOffset) : null;
            const vbList = errIndex ? readBer(pdu.value, errIndex.nextOffset) : null;
            if (!errStatus || errStatus.value[0] !== 0 || !vbList || vbList.tag !== 0x30) return done(null);
            const vb = readBer(vbList.value, 0);
            if (!vb || vb.tag !== 0x30) return done(null);
            const oidNode = readBer(vb.value, 0);
            const valNode = oidNode ? readBer(vb.value, oidNode.nextOffset) : null;
            if (!oidNode || oidNode.tag !== 0x06 || !valNode) return done(null);
            // Ignore noSuchObject (0x80), noSuchInstance (0x81), endOfMibView (0x82)
            if (valNode.tag === 0x80 || valNode.tag === 0x81 || valNode.tag === 0x82) return done(null);
            const nextOid = decodeOid(oidNode.value);
            if (!nextOid || !nextOid.startsWith(prefix) || nextOid === oid) return done(null);
            done({ oid: nextOid, tag: valNode.tag, value: Buffer.from(valNode.value) });
          } catch {
            done(null);
          }
        };
        const timer = setTimeout(() => done(null), timeoutMs);
        socket.once('error', onErr);
        socket.once('message', onMsg);
        try {
          const pkt = buildSnmpGetNextPacket(community, requestId++, oid);
          socket.send(pkt, port, host, (err) => {
            if (err) done(null);
          });
        } catch {
          done(null);
        }
      });

    const sendGetNextWithRetry = async (oid: string): Promise<SnmpWalkEntry | null> => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await sendGetNext(oid);
        if (res) return res;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 80));
        }
      }
      return null;
    };

    for (let i = 0; i < maxRows; i++) {
      const next = await sendGetNextWithRetry(currentOid);
      if (!next) break;
      entries.push(next);
      currentOid = next.oid;
    }
  } finally {
    try {
      socket.close();
    } catch {
      // ignore close error
    }
  }

  return entries;
}

export async function probeVsolEponOnus(
  target: OltProbeTarget,
  snmpCommunity: string,
): Promise<{
  ponPorts: LivePonPortSummary[];
  onus: LiveOltOnu[];
  onuNote: string;
  stats: { macCount: number; statusCount: number; nameCount: number; rxCount: number };
}> {
  if (!target.enabled || !snmpCommunity || target.vendor.toLowerCase() !== 'vsol') {
    return { ponPorts: [], onus: [], onuNote: '', stats: { macCount: 0, statusCount: 0, nameCount: 0, rxCount: 0 } };
  }

  // Standard VSOL V1600D EPON ONU authInfo2 table: 1.3.6.1.4.1.37950.1.1.5.12.1.25.1.<col>.<pon>.<onu>
  // .4 = lineStatus2 (1=online, 0=offline), .5 = MAC, .9 = ONU name/desc
  // Optical RX power: 1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1.7.<pon>.<onu>
  const macRows = await snmpV2cWalk(target.host, target.snmpPort, snmpCommunity, '1.3.6.1.4.1.37950.1.1.5.12.1.25.1.5', 1400, 320);
  const statusRows = await snmpV2cWalk(target.host, target.snmpPort, snmpCommunity, '1.3.6.1.4.1.37950.1.1.5.12.1.25.1.4', 1400, 320);
  const nameRows = await snmpV2cWalk(target.host, target.snmpPort, snmpCommunity, '1.3.6.1.4.1.37950.1.1.5.12.1.25.1.9', 1400, 320);
  const rxRows = await snmpV2cWalk(target.host, target.snmpPort, snmpCommunity, '1.3.6.1.4.1.37950.1.1.5.12.2.1.8.1.7', 1400, 320);

  const onuMap = new Map<string, LiveOltOnu>();
  const ensureOnu = (ponPort: number, onuId: number) => {
    const key = `${ponPort}.${onuId}`;
    let row = onuMap.get(key);
    if (!row) {
      row = {
        ponPort,
        portLabel: `PON ${ponPort}`,
        onuId,
        name: `ONU ${ponPort}/${onuId}`,
        macAddress: '',
        status: 'offline',
        rxDbm: null,
      };
      onuMap.set(key, row);
    }
    return row;
  };

  const extractIndex = (oid: string): { ponPort: number; onuId: number } | null => {
    const parts = oid.split('.').map(Number);
    if (parts.length < 2) return null;
    const onuId = parts[parts.length - 1];
    const ponPort = parts[parts.length - 2];
    if (!Number.isInteger(ponPort) || !Number.isInteger(onuId) || ponPort <= 0 || ponPort > 32 || onuId <= 0 || onuId > 256) {
      return null;
    }
    return { ponPort, onuId };
  };

  for (const r of macRows) {
    const idx = extractIndex(r.oid);
    if (!idx) continue;
    const mac = formatMacBytes(r.value);
    if (mac) ensureOnu(idx.ponPort, idx.onuId).macAddress = mac;
  }
  let matchedStatusCount = 0;
  for (const r of statusRows) {
    const idx = extractIndex(r.oid);
    if (!idx) continue;
    const onu = ensureOnu(idx.ponPort, idx.onuId);
    if (r.tag === 0x02) {
      const code = decodeSignedInt(r.value);
      onu.status = code === 1 ? 'online' : 'offline';
    } else {
      const raw = r.value.toString('utf8').trim().toLowerCase();
      onu.status = raw === '1' || raw === 'online' || raw === 'up' || raw === 'registered' ? 'online' : 'offline';
    }
    matchedStatusCount++;
  }
  for (const r of nameRows) {
    const idx = extractIndex(r.oid);
    if (!idx) continue;
    const txt = sanitizeText(r.value.toString('utf8'), 60);
    if (txt && !/^0+$/.test(txt)) ensureOnu(idx.ponPort, idx.onuId).name = txt;
  }
  for (const r of rxRows) {
    const idx = extractIndex(r.oid);
    if (!idx) continue;
    const dbm = parseOpticalDbm(r.tag, r.value);
    if (dbm !== null) {
      const onu = ensureOnu(idx.ponPort, idx.onuId);
      onu.rxDbm = dbm;
      if (matchedStatusCount === 0 && dbm < 0 && dbm >= -50) {
        onu.status = 'online';
      }
    }
  }

  const stats = {
    macCount: macRows.length,
    statusCount: statusRows.length,
    nameCount: nameRows.length,
    rxCount: rxRows.length,
  };
  const onus = Array.from(onuMap.values()).sort((a, b) => a.ponPort - b.ponPort || a.onuId - b.onuId);
  if (onus.length === 0) {
    return {
      ponPorts: [],
      onus: [],
      onuNote:
        'SNMP sistem OK, tetapi tabel ONU/dBm firmware VSOL ini belum merespon OID standar 37950.1.1.5.12. Jalankan snmpwalk di VPS untuk mencocokkan OID firmware Anda.',
      stats,
    };
  }

  const byPon = new Map<number, LiveOltOnu[]>();
  for (const o of onus) {
    const list = byPon.get(o.ponPort) || [];
    list.push(o);
    byPon.set(o.ponPort, list);
  }

  const ponPorts: LivePonPortSummary[] = Array.from(byPon.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([ponPort, list]) => {
      const online = list.filter((o) => o.status === 'online').length;
      const rxVals = list.map((o) => o.rxDbm).filter((v): v is number => v !== null);
      const avgRxDbm = rxVals.length > 0 ? Number((rxVals.reduce((a, b) => a + b, 0) / rxVals.length).toFixed(1)) : null;
      const worstRxDbm = rxVals.length > 0 ? Number(Math.min(...rxVals).toFixed(1)) : null;
      const condition: LivePonPortSummary['condition'] =
        online === 0 && list.length > 0
          ? 'los'
          : (worstRxDbm !== null && worstRxDbm <= -26) || online < list.length
            ? 'warning'
            : 'normal';
      const offline = list.length - online;
      return {
        id: `${target.id}-pon-${ponPort}`,
        oltId: target.id,
        oltName: target.name,
        tech: 'EPON',
        ponPort,
        portLabel: `PON ${ponPort}`,
        onuOnline: online,
        onuTotal: list.length,
        avgRxDbm,
        worstRxDbm,
        condition,
        note: offline > 0 ? `${offline} ONU offline` : rxVals.length > 0 ? 'Stabil (SNMP Live)' : 'ONU terbaca (cek OID dBm)',
      };
    });

  return { ponPorts, onus, onuNote: '', stats };
}

function buildPonPortSummaries(target: OltProbeTarget, onus: LiveOltOnu[]): LivePonPortSummary[] {
  const byPon = new Map<number, LiveOltOnu[]>();
  for (const o of onus) {
    const list = byPon.get(o.ponPort) || [];
    list.push(o);
    byPon.set(o.ponPort, list);
  }

  return Array.from(byPon.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([ponPort, list]) => {
      const online = list.filter((o) => o.status === 'online').length;
      const rxVals = list.map((o) => o.rxDbm).filter((v): v is number => v !== null);
      const avgRxDbm = rxVals.length > 0 ? Number((rxVals.reduce((a, b) => a + b, 0) / rxVals.length).toFixed(1)) : null;
      const worstRxDbm = rxVals.length > 0 ? Number(Math.min(...rxVals).toFixed(1)) : null;
      const condition: LivePonPortSummary['condition'] =
        online === 0 && list.length > 0
          ? 'los'
          : (worstRxDbm !== null && worstRxDbm <= -26) || online < list.length
            ? 'warning'
            : 'normal';
      const offline = list.length - online;
      return {
        id: `${target.id}-pon-${ponPort}`,
        oltId: target.id,
        oltName: target.name,
        tech: 'EPON',
        ponPort,
        portLabel: `PON ${ponPort}`,
        onuOnline: online,
        onuTotal: list.length,
        avgRxDbm,
        worstRxDbm,
        condition,
        note: offline > 0 ? `${offline} ONU offline` : rxVals.length > 0 ? 'Stabil (SNMP Live)' : 'ONU terbaca (cek OID dBm)',
      };
    });
}

export async function probeHiosoEponOnus(
  target: OltProbeTarget,
  snmpCommunity: string,
): Promise<{
  ponPorts: LivePonPortSummary[];
  onus: LiveOltOnu[];
  onuNote: string;
  stats: { macCount: number; statusCount: number; nameCount: number; rxCount: number };
}> {
  if (!target.enabled || !snmpCommunity || target.vendor.toLowerCase() !== 'hioso') {
    return { ponPorts: [], onus: [], onuNote: '', stats: { macCount: 0, statusCount: 0, nameCount: 0, rxCount: 0 } };
  }

  // Verified on HiOSO HA7302CSM (enterprise OID 1.3.6.1.4.1.25355):
  // MAC:    1.3.6.1.4.1.25355.3.2.6.3.2.1.11.1.<pon>.<onu> (12-char hex string)
  // Name:   1.3.6.1.4.1.25355.3.2.6.3.2.1.37.1.<pon>.<onu>
  // Status: 1.3.6.1.4.1.25355.3.2.6.3.2.1.39.1.<pon>.<onu> (1 = online, 2 = offline)
  // RX dBm: 1.3.6.1.4.1.25355.3.2.6.14.2.1.8.1.<pon>.<onu> (string dBm e.g. "-20.32" or "na")
  const macRows = await snmpV2cWalk(target.host, target.snmpPort, snmpCommunity, '1.3.6.1.4.1.25355.3.2.6.3.2.1.11.1', 3000, 320);
  const statusRows = await snmpV2cWalk(target.host, target.snmpPort, snmpCommunity, '1.3.6.1.4.1.25355.3.2.6.3.2.1.39.1', 3000, 320);
  const nameRows = await snmpV2cWalk(target.host, target.snmpPort, snmpCommunity, '1.3.6.1.4.1.25355.3.2.6.3.2.1.37.1', 3000, 320);
  const rxRows = await snmpV2cWalk(target.host, target.snmpPort, snmpCommunity, '1.3.6.1.4.1.25355.3.2.6.14.2.1.8.1', 3000, 320);

  const onuMap = new Map<string, LiveOltOnu>();
  const ensureOnu = (ponPort: number, onuId: number) => {
    const key = `${ponPort}.${onuId}`;
    let row = onuMap.get(key);
    if (!row) {
      row = {
        ponPort,
        portLabel: `PON ${ponPort}`,
        onuId,
        name: `ONU ${ponPort}/${onuId}`,
        macAddress: '',
        status: 'offline',
        rxDbm: null,
      };
      onuMap.set(key, row);
    }
    return row;
  };

  const extractIndex = (oid: string): { ponPort: number; onuId: number } | null => {
    const parts = oid.split('.').map(Number);
    if (parts.length < 2) return null;
    const onuId = parts[parts.length - 1];
    const ponPort = parts[parts.length - 2];
    if (!Number.isInteger(ponPort) || !Number.isInteger(onuId) || ponPort <= 0 || ponPort > 32 || onuId <= 0 || onuId > 256) {
      return null;
    }
    return { ponPort, onuId };
  };

  for (const r of macRows) {
    const idx = extractIndex(r.oid);
    if (!idx) continue;
    const mac = formatMacBytes(r.value);
    if (mac) ensureOnu(idx.ponPort, idx.onuId).macAddress = mac;
  }

  let matchedStatusCount = 0;
  for (const r of statusRows) {
    const idx = extractIndex(r.oid);
    if (!idx) continue;
    const onu = ensureOnu(idx.ponPort, idx.onuId);
    if (r.tag === 0x02) {
      const code = decodeSignedInt(r.value);
      onu.status = code === 1 ? 'online' : 'offline';
    } else {
      const raw = r.value.toString('utf8').trim().toLowerCase();
      onu.status = raw === '1' || raw === 'online' || raw === 'up' || raw === 'registered' ? 'online' : 'offline';
    }
    matchedStatusCount++;
  }

  for (const r of nameRows) {
    const idx = extractIndex(r.oid);
    if (!idx) continue;
    const txt = sanitizeText(r.value.toString('utf8'), 60);
    if (txt && !/^0+$/.test(txt)) ensureOnu(idx.ponPort, idx.onuId).name = txt;
  }

  let parsedRxCount = 0;
  for (const r of rxRows) {
    const idx = extractIndex(r.oid);
    if (!idx) continue;
    const dbm = parseOpticalDbm(r.tag, r.value);
    if (dbm !== null) {
      const onu = ensureOnu(idx.ponPort, idx.onuId);
      onu.rxDbm = dbm;
      parsedRxCount++;
      if (matchedStatusCount === 0 && dbm < 0 && dbm >= -50) {
        onu.status = 'online';
      }
    }
  }

  const stats = {
    macCount: macRows.length,
    statusCount: statusRows.length,
    nameCount: nameRows.length,
    rxCount: parsedRxCount,
  };
  const onus = Array.from(onuMap.values()).sort((a, b) => a.ponPort - b.ponPort || a.onuId - b.onuId);
  if (onus.length === 0) {
    return {
      ponPorts: [],
      onus: [],
      onuNote:
        'SNMP sistem OK, tetapi tabel ONU/dBm firmware HiOSO ini belum merespon OID 25355.3.2.6.3.2.1. Jalankan snmpwalk di VPS untuk mencocokkan OID firmware Anda.',
      stats,
    };
  }

  return { ponPorts: buildPonPortSummaries(target, onus), onus, onuNote: '', stats };
}

