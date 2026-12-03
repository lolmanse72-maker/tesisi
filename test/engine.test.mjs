import test from 'node:test';
import assert from 'node:assert/strict';
import {COMMANDS,TerminalEngine} from '../public/engine.mjs';

test('ships with a realistic home, sample files, and Russian command help',()=>{
  const sh=new TerminalEngine();
  assert.equal(sh.execute('pwd').text,'/home/guest\n');
  assert.match(sh.execute('ls').text,/documents\//);
  assert.match(sh.execute('cat README.txt').text,/симулятор Linux/);
  assert.match(sh.execute('help').text,/Справка/);
  assert.equal(Object.keys(COMMANDS).length>=25,true);
});

test('creates directories, manages files, and navigates by absolute, relative, and home paths',()=>{
  const sh=new TerminalEngine();
  const run=line=>assert.equal(sh.execute(line).error,undefined,line);
  run('mkdir -p projects/demo');run('cd projects/demo');
  assert.equal(sh.cwd,'/home/guest/projects/demo');
  run('touch ".secret file"');
  assert.doesNotMatch(sh.execute('ls').text,/secret/);
  assert.match(sh.execute('ls -la').text,/\.secret file/);
  run('echo "hi" > ".secret file"');run('echo "again" >> ".secret file"');
  assert.equal(sh.execute('cat ".secret file"').text,'hi\nagain\n');
  run('cd ..');run('cp -r demo demo-copy'); run('mv demo-copy copied');
  assert.match(sh.execute('tree .').text,/copied\//);
  assert.equal(sh.execute('cat "copied/.secret file"').text,'hi\nagain\n');
  assert.equal(sh.execute('rm copied').error,true);
  run('rm -r copied');run('cd ~');
  assert.equal(sh.cwd,sh.home);
});

test('tokenizes escapes, quotes and comments without interpreting code',()=>{
  const sh=new TerminalEngine();
  assert.equal(sh.execute(String.raw`echo "a b" 'c|d' e\ f # comment`).text,'a b c|d e f\n');
  assert.equal(sh.execute(String.raw`echo escaped\|pipe "path\segment"`).text,'escaped|pipe path\\segment\n');
  assert.equal(sh.execute("echo '$HOME' \"$HOME\" $constructor").text,'$HOME /home/guest \n');
  assert.equal(sh.execute("mkdir 'weird name'; cd 'weird name'; echo $PWD").text,'/home/guest/weird name\n');
  assert.equal(sh.execute('false; echo $?').text,'1\n');
  assert.equal(sh.execute('echo $(date)').text,'$(date)\n');
  assert.equal(sh.execute('echo <').error,true);
  assert.equal(sh.execute('echo unclosed"').error,true);
  assert.equal(sh.execute('echo test &&').error,true);
});

test('pipes data, handles conditional chains, and supports useful filters',()=>{
  const sh=new TerminalEngine();
  sh.execute('echo Zebra > list; echo apple >> list; echo apple >> list; echo bananas >> list');
  assert.equal(sh.execute('cat < list | sort | uniq | head -n 2').text,'Zebra\napple\n');
  assert.equal(sh.execute('grep -in APP list').text,'2:apple\n3:apple\n');
  assert.equal(sh.execute('tail -1 list | wc -lwc').text,'1  1  8\n');
  assert.equal(sh.execute('grep missing list || echo fallback').text,'fallback\n');
  assert.equal(sh.execute('false && echo nope; true && echo yes').text,'yes\n');
  assert.equal(sh.execute('echo -n "привет" | wc -c').text,'12\n');
  assert.equal(sh.execute('tail -n 0 list').text,'');
});

test('persists virtual files and bounded history between reloads',()=>{
  const sh=new TerminalEngine();
  sh.execute('cd documents');sh.execute('echo saved > example.txt');
  const recovered=new TerminalEngine({state:JSON.parse(JSON.stringify(sh.serialize()))});
  assert.equal(recovered.cwd,'/home/guest/documents');
  assert.deepEqual(recovered.history,['cd documents','echo saved > example.txt']);
  assert.equal(recovered.execute('cat example.txt').text,'saved\n');
  assert.equal(recovered.execute('clear').clear,true);
  for(let i=0;i<250;i++)recovered.execute('true');
  assert.equal(recovered.history.length,200);
});

test('completes unique commands, shared prefixes, quoted file names and paths',()=>{
  const sh=new TerminalEngine();
  assert.deepEqual(sh.complete('pw'),{value:'pwd ',matches:['pwd']});
  assert.deepEqual(sh.complete('cat RE'),{value:'cat README.txt ',matches:['README.txt']});
  assert.equal(sh.complete('cd doc').value,'cd documents/');
  assert.equal(sh.complete('cat ~/doc').value,'cat ~/documents/');
  sh.execute('touch "hello world.txt"');
  assert.equal(sh.complete('cat hel').value,"cat 'hello world.txt' ");
  sh.execute("mkdir 'two words'; touch 'two words/#$name'");
  const escaped=sh.complete("cat 'two words/'#").value;
  assert.equal(escaped,"cat 'two words/#$name' ");
  assert.equal(sh.execute(escaped).error,undefined);
  assert.ok(sh.complete('t').matches.includes('touch'));
  assert.equal(sh.complete('echo abc | gr').value,'echo abc | grep ');
});

test('rejects invalid paths and protects current/root directories',()=>{
  const sh=new TerminalEngine();
  for(const line of ['rm -rf /','rm -rf /home','cd README.txt','mkdir /missing/child','cp -r . documents/copy','echo x > documents','rm -r unknown']){
    assert.equal(sh.execute(line).error,true,line);
  }
  assert.match(sh.execute('cat README.txt').text,/Linux/);
  assert.equal(sh.execute('rm -f unknown').error,undefined);
  assert.equal(sh.execute('fetch example.org').error,true);
  assert.equal(sh.execute('eval console.log').error,true);
});

test('falls back to the starter filesystem when storage is malformed',()=>{
  const sh=new TerminalEngine({state:{cwd:'/bad',entries:[['/bad',{kind:'file',text:'broken'}]]}});
  assert.equal(sh.cwd,'/home/guest');
  assert.equal(sh.execute('pwd').text,'/home/guest\n');
});
