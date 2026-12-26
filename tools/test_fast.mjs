// Runs the tests in 8 parts side by side: npm run test:fast
import { spawn } from 'node:child_process';
const N = Number(process.env.PARTS || 8);
const results = await Promise.all(Array.from({ length: N }, (_, i) => new Promise(done => {
  const p = spawn('npm', ['test'], { env: { ...process.env, TEST_PART: `${i + 1}/${N}` } });
  let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => done({ i, code, out }));
})));
for (const r of results) {
  if (r.code) console.log(r.out.split(/^(?=ok |not ok |# Subtest)/m).filter(b => b.startsWith("not ok")).join("\n"));
  const n = k => (r.out.match(new RegExp(`(?:#|\u2139) ${k} (\\d+)`)) || [])[1];
  console.log(`Part ${r.i + 1}: ${n('pass')} passed, ${n('fail')} failed`);
}
process.exit(results.some(r => r.code) ? 1 : 0);
