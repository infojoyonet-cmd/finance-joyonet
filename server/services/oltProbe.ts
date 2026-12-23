import dgram from 'dgram';
import net from 'net';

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
