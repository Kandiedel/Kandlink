import { isIP } from 'node:net';

/**
 * Writes a tiny country database in the MaxMind DB format (IPv6 tree, 24-bit records),
 * so the tests do not depend on the real, separately downloaded file.
 * Spec: https://maxmind.github.io/MaxMind-DB/
 */
export function countryDatabase(networks: Readonly<Record<string, string>>): Buffer {
  /** A child node, an offset in the data section, or nothing. */
  type Slot = Node | number | null;
  interface Node {
    left: Slot;
    right: Slot;
  }
  const root: Node = { left: null, right: null };
  const data: Buffer[] = [];
  let dataSize = 0;

  for (const [network, code] of Object.entries(networks)) {
    const record = dataSize;
    const entry = map({ country: map({ iso_code: string(code) }) });
    data.push(entry);
    dataSize += entry.length;
    const bits = networkBits(network);
    let node = root;
    for (const [index, bit] of bits.entries()) {
      const side = bit === 1 ? 'right' : 'left';
      if (index === bits.length - 1) {
        node[side] = record;
      } else {
        const next = node[side];
        if (typeof next === 'object' && next !== null) {
          node = next;
        } else {
          const created: Node = { left: null, right: null };
          node[side] = created;
          node = created;
        }
      }
    }
  }

  const nodes: Node[] = [];
  const numbers = new Map<Node, number>();
  const queue = [root];
  for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
    numbers.set(node, nodes.length);
    nodes.push(node);
    for (const child of [node.left, node.right]) {
      if (typeof child === 'object' && child !== null) {
        queue.push(child);
      }
    }
  }
  const nodeCount = nodes.length;
  const value = (record: Slot): number => {
    if (record === null) {
      return nodeCount;
    }
    if (typeof record === 'number') {
      return nodeCount + 16 + record;
    }
    return numbers.get(record) ?? nodeCount;
  };
  const tree = Buffer.alloc(nodeCount * 6);
  for (const [index, node] of nodes.entries()) {
    tree.writeUIntBE(value(node.left), index * 6, 3);
    tree.writeUIntBE(value(node.right), index * 6 + 3, 3);
  }

  const metadata = map({
    node_count: uint32(nodeCount),
    record_size: uint16(24),
    ip_version: uint16(6),
    database_type: string('Test-Country'),
    languages: array([string('en')]),
    binary_format_major_version: uint16(2),
    binary_format_minor_version: uint16(0),
    build_epoch: uint32(Math.floor(Date.UTC(2026, 11, 1) / 1000)),
    description: map({ en: string('Test database') }),
  });
  return Buffer.concat([
    tree,
    Buffer.alloc(16),
    ...data,
    Buffer.from('ABCDEF4D61784D696E642E636F6D', 'hex'),
    metadata,
  ]);
}

/** The leading bits of a network such as `203.0.113.0/24` (IPv4 under `::/96`). */
function networkBits(network: string): number[] {
  const [address = '', length = ''] = network.split('/');
  const bytes =
    isIP(address) === 4
      ? [...Buffer.alloc(12), ...address.split('.').map(Number)]
      : ipv6Bytes(address);
  const prefix = Number(length) + (isIP(address) === 4 ? 96 : 0);
  return Array.from({ length: prefix }, (_, index) => {
    const byte = bytes[Math.floor(index / 8)] ?? 0;
    return (byte >> (7 - (index % 8))) & 1;
  });
}

function ipv6Bytes(address: string): number[] {
  const [head = '', tail = ''] = address.split('::');
  const groups = (part: string) => (part === '' ? [] : part.split(':'));
  const missing = 8 - groups(head).length - groups(tail).length;
  return [...groups(head), ...Array<string>(missing).fill('0'), ...groups(tail)].flatMap(
    (group) => {
      const number = Number.parseInt(group, 16);
      return [number >> 8, number & 0xff];
    },
  );
}

function control(type: number, size: number): Buffer {
  if (size >= 29) {
    throw new RangeError('Only short values are supported');
  }
  return type <= 7 ? Buffer.of((type << 5) | size) : Buffer.of(size, type - 7);
}

function string(value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  return Buffer.concat([control(2, bytes.length), bytes]);
}

function unsigned(type: number, value: number, maxBytes: number): Buffer {
  const bytes: number[] = [];
  for (let rest = value; rest > 0; rest = Math.floor(rest / 256)) {
    bytes.unshift(rest % 256);
  }
  if (bytes.length > maxBytes) {
    throw new RangeError('Value too large');
  }
  return Buffer.concat([control(type, bytes.length), Buffer.from(bytes)]);
}

function uint16(value: number): Buffer {
  return unsigned(5, value, 2);
}

function uint32(value: number): Buffer {
  return unsigned(6, value, 4);
}

function map(entries: Readonly<Record<string, Buffer>>): Buffer {
  const pairs = Object.entries(entries);
  return Buffer.concat([
    control(7, pairs.length),
    ...pairs.flatMap(([key, entry]) => [string(key), entry]),
  ]);
}

function array(items: readonly Buffer[]): Buffer {
  return Buffer.concat([control(11, items.length), ...items]);
}
