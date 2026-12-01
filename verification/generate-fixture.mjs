import fs from 'node:fs/promises';
import {pbkdf2Sync} from 'node:crypto';
const names = ['张三', '李四', '200斤', '小鱼', '王五', '陈六', 'mary亚蕾', '赵一', '孙二', '周三', '吴四', '郑五'];
const players = Array.from({ length: 200 }, (_, index) => ({
  id: `person-${index}`, name: names[index] || `球员${index + 1}`, aliases: []
}));
function record(date, index) {
  const people = players.slice(0, 4 + index % 9).map(person => ({ ...person }));
  const paid = index % 5 ? null : 42000 + index * 100;
  return { id: `real:${date}`, date, headcount: people.length, people,
    courts: index === 117 ? [{ number: 15, start: '19:56', end: '04:20', cost: 18867 },
      { number: 2, start: '19:50', end: '23:00', cost: 8500 }, { number: 3, start: '20:10', end: '22:30', cost: 6500 }] : [],
    total: paid, paid, manualAmount: null, perPerson: paid === null ? null : Math.ceil(paid / people.length),
    source: { kind: 'manual', reviewFlags: [] } };
}
const records = [record('2025-12-26', 0)];
for (let index = 0; index < 117; index++) {
  const stamp = Date.UTC(2026, 0, 2) + Math.floor(index * 332 / 116) * 86400000;
  records.push(record(new Date(stamp).toISOString().slice(0, 10), index + 1));
}
const real = { schema: 2, dataset: 'real', timezone: 'Asia/Shanghai', currency: 'CNY', amountUnit: 'fen', records, players };
const simulation = structuredClone(real);
simulation.dataset = 'simulation';
simulation.records = records.map(item => ({ ...item, id: item.id.replace('real:', 'simulation:') }));
function credential(password, salt) {
  return { algorithm: 'PBKDF2-SHA256', iterations: 210000, salt,
    hash: pbkdf2Sync(password, Buffer.from(salt, 'hex'), 210000, 32, 'sha256').toString('hex') };
}
const security = { schema: 1, roles: {
  admin: credential('admin-test', '0123456789abcdef0123456789abcdef'),
  root: credential('root-test', 'abcdef0123456789abcdef0123456789')
} };
const setupMock = `
  const mockFiles = new Map();
  let mockVersion = 1;
  const mockWrites = [];
  const mockRequests = [];
  const mockConfirms = [];
  const mockConfirmQueue = [];
  let mockFailStateRead = false;
  const saveMock = (name, value) => mockFiles.set(name, { value: structuredClone(value), sha: 'sha-' + mockVersion++ });
  saveMock('/contents/badminton-data/v2/real/state.json', ${JSON.stringify(real)});
  saveMock('/contents/badminton-data/v2/simulation/state.json', ${JSON.stringify(simulation)});
  saveMock('/contents/badminton-data/v2/security.json', ${JSON.stringify(security)});
  for (const dataset of ['real', 'simulation']) {
    const state = mockFiles.get('/contents/badminton-data/v2/' + dataset + '/state.json').value;
    for (let index = 0; index < 15; index++) {
      const stamp = new Date(Date.UTC(2026, 10, 30) - index * 7 * 86400000).toISOString().slice(0, 10).replaceAll('-', '');
      const sample = state.records.slice(0, state.records.length - index);
      const years = [...new Set(sample.map(record => record.date.slice(0, 4)))].map(year => ({
        schema: 2, dataset, timezone: 'Asia/Shanghai', currency: 'CNY', amountUnit: 'fen', year,
        records: sample.filter(record => record.date.startsWith(year))
      }));
      saveMock('/contents/badminton-backups/' + dataset + '/archives_' + stamp + '.json', {
        schema: 2, dataset, backupDate: stamp, timezone: 'Asia/Shanghai', currency: 'CNY', amountUnit: 'fen', players: state.players, years
      });
    }
  }
  localStorage.setItem('four_seasons_badminton_settings_dataset','simulation');
  localStorage.setItem('four_seasons_badminton_settings_cloud_v2_simulation',JSON.stringify({readAt:Date.now(),years:[['2099',{sha:'retired',records:[{id:'simulation:2099-01-01',date:'2099-01-01',headcount:4,people:[],courts:[],paid:null,total:null,manualAmount:null,perPerson:null,source:{kind:'simulation'}}]}]]}));
  window.confirm = message => { mockConfirms.push(message); return mockConfirmQueue.length ? mockConfirmQueue.shift() : false; };
  window.fetch = async (input, options = {}) => {
    const url = new URL(input);
    if (url.hostname !== 'gitee.com') throw new Error('Unexpected external request');
    const name = decodeURIComponent(url.pathname.replace('/api/v5/repos/nianxiaoxiao/four-seasons-badminton', ''));
    const method = options.method || 'GET';
    mockRequests.push({ name, method });
    const respond = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
    if (name.startsWith('/branches/')) return respond({ name: name.slice('/branches/'.length), commit: { sha: mockVersion.toString(16).padStart(40, '0') } });
    if (method === 'GET') {
      if (mockFailStateRead && name.endsWith('/real/state.json')) return respond({ message:'temporary failure' },500);
      const info = mockFiles.get(name);
      if (info) return respond({ sha: info.sha, content: btoa(unescape(encodeURIComponent(JSON.stringify(info.value)))) });
      const children = [...mockFiles.keys()].filter(key => key.startsWith(name + '/') && !key.slice(name.length + 1).includes('/'));
      if (children.length) return respond(children.map(key => ({ name: key.slice(name.length + 1), type: 'file', path: key.slice('/contents/'.length) })));
      return respond({ message: 'path' }, 404);
    }
    const fields = JSON.parse(options.body);
    const previous = mockFiles.get(name);
    if (method === 'PUT' || method === 'DELETE') {
      if (!previous || fields.sha !== previous.sha) return respond({ message: 'conflict' }, 409);
    } else if (method === 'POST' && previous) return respond({ message: 'exists' }, 400);
    if (method === 'DELETE') {
      mockFiles.delete(name); mockWrites.push({ name, method }); return respond({});
    }
    const value = JSON.parse(decodeURIComponent(escape(atob(fields.content))));
    saveMock(name, value);
    mockWrites.push({ name, method, value });
    return respond({ content: { sha: mockFiles.get(name).sha } });
  };
`;

await fs.writeFile('verification/assets/mock-cloud.js',setupMock);
