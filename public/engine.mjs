export const COMMANDS = Object.freeze({
  help:'Справка о командах', pwd:'Текущий каталог', ls:'Список файлов (-a, -l)',
  cd:'Перейти в каталог', mkdir:'Создать каталог (-p)', rmdir:'Удалить пустой каталог (-p)',
  touch:'Создать пустой файл', cat:'Показать содержимое файлов', echo:'Вывести текст (-n)',
  cp:'Копировать (-r)', mv:'Переместить или переименовать', rm:'Удалить (-r, -f)',
  tree:'Дерево каталогов', head:'Первые строки (-n N)', tail:'Последние строки (-n N)',
  wc:'Подсчитать строки, слова и байты (-l, -w, -c)', grep:'Поиск текста (-i, -n, -v)',
  sort:'Сортировать строки (-r, -u)', uniq:'Убрать соседние дубликаты (-c)',
  date:'Текущая дата и время', whoami:'Имя пользователя', uname:'Информация о системе (-a)',
  hostname:'Имя хоста', history:'История команд', clear:'Очистить экран',
  true:'Завершить успешно', false:'Завершить с ошибкой'
});
const HOME='/home/guest', MAX_NODES=1000, MAX_BYTES=400_000, MAX_TEXT=250_000;
const dir=()=>({kind:'dir'}), file=(text='')=>({kind:'file',text});
const member=(object,key)=>Object.hasOwn(object,key);
const splitPath=p=>p.split('/').filter(Boolean);
const parent=p=>p.slice(0,p.lastIndexOf('/'))||'/';
const basename=p=>p.slice(p.lastIndexOf('/')+1);
const within=(p,d)=>d==='/'?p.startsWith('/'):p===d||p.startsWith(d+'/');
const baseEntries=()=>[
  ['/',dir()],['/home',dir()],[HOME,dir()],[HOME+'/documents',dir()],
  [HOME+'/README.txt',file('Добро пожаловать в Web Terminal!\nЭто симулятор Linux, работающий в браузере.\nПопробуйте: help, ls -la, cat README.txt\n')],
  [HOME+'/documents/notes.txt',file('Здесь можно хранить виртуальные файлы.\n')],
  ['/etc',dir()],['/etc/os-release',file('NAME="Web Linux"\nPRETTY_NAME="Web Linux (симулятор)"\n')],
  ['/tmp',dir()]
];
const bytes=s=>new TextEncoder().encode(s).length;
const lines=s=>s===''?[]:s.replace(/\n$/,'').split('\n');
const pushLines=ls=>ls.length?ls.join('\n')+'\n':'';
const literalPattern=/^[^\s'"\\|><;&#$]*$/;
const shellWord=s=>literalPattern.test(s)?s:"'"+s.replaceAll("'","'\\''")+"'";
function tokenize(line) {
  const tokens=[]; let word='', started=false, quote='', variables=[];
  function flush(){if(started){tokens.push({word,variables});word='';variables=[];started=false;}}
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(!quote&&/\s/.test(c)){flush();continue;}
    if(!quote&&c==='#'&&!started)break;
    if(c==='\\'&&quote!=="'"){
      if(i+1>=line.length)throw Error('незавершённое экранирование');
      const next=line[i+1];
      if(!quote||['"','\\','$'].includes(next)){word+=next;i++;}
      else word+=c;
      started=true;continue;
    }
    if((c==="'"||c==='"')&&(!quote||quote===c)){quote=quote?'':c;started=true;continue;}
    if(c==='$'&&quote!=="'"){
      const m=line.slice(i+1).match(/^(?:\{([A-Za-z_][A-Za-z_0-9]*|\?)\}|([A-Za-z_][A-Za-z_0-9]*|\?))/);
      if(m){variables.push([word.length,m[1]||m[2]]);i+=m[0].length;started=true;continue;}
    }
    if(!quote&&(c==='|'||c==='>'||c==='<'||c===';'||c==='&')){
      flush();
      const op=((c==='&'||c==='|'||c==='>')&&line[i+1]===c)?c+line[++i]:c;
      tokens.push({op});continue;
    }
    word+=c;started=true;
  }
  if(quote)throw Error('незакрытая кавычка');
  flush();return tokens;
}
function expand(token,env) {
  let cursor=0,text='';
  for(const [offset,key] of token.variables){
    text+=token.word.slice(cursor,offset)+(member(env,key)?env[key]:'');cursor=offset;
  }
  return text+token.word.slice(cursor);
}
function parse(tokens) {
  const groups=[];let pipeline=[], stage={words:[]}, connector='';
  const endStage=()=>{if(!stage.words.length)throw Error('ожидалась команда');pipeline.push(stage);stage={words:[]};};
  const endGroup=()=>{endStage();groups.push({pipeline,connector});pipeline=[];};
  for(let i=0;i<tokens.length;i++){
    const {op}=tokens[i];
    if(!op){stage.words.push(tokens[i]);continue;}
    if(op==='<'||op==='>'||op==='>>'){
      const next=tokens[++i];if(!next||next.op)throw Error('после '+op+' укажи имя файла');
      if(op==='<')stage.input=next;else stage.output={path:next,append:op==='>>'};
    } else if(op==='|')endStage();
    else if(op===';'||op==='&&'||op==='||'){endGroup();connector=op;}
    else throw Error('фоновый режим не поддерживается');
  }
  if(stage.words.length||pipeline.length||stage.input||stage.output)endGroup();
  else if(connector&&connector!==';')throw Error('ожидалась команда');
  return groups;
}
function options(args, allowed='') {
  const opts=new Set();const rest=[];let reading=true;
  for(const a of args){
    if(reading&&a==='--'){reading=false;continue;}
    if(reading&&/^-[^-].*/.test(a)){
      for(const c of a.slice(1)){if(!allowed.includes(c))throw Error('неизвестный флаг -'+c);opts.add(c);}
    } else rest.push(a);
  }
  return {opts,rest};
}
function needed(args,n=1){if(args.length<n)throw Error('не хватает аргументов');}
function restore(raw){
  if(!raw||!Array.isArray(raw.entries)||raw.entries.length>MAX_NODES)return null;
  const next=new Map();let size=0;
  for(const entry of raw.entries){
    if(!Array.isArray(entry)||entry.length!==2)return null;
    const [p,n]=entry;
    if(typeof p!=='string'||p.length>1024||!p.startsWith('/')||p.includes('\0')||
      (p!=='/'&&(p.endsWith('/')||p.includes('//')||splitPath(p).some(s=>s==='.'||s==='..'||s.length>255)))||
      next.has(p)||!n||!['file','dir'].includes(n.kind))return null;
    if(n.kind==='file'){
      if(typeof n.text!=='string'||n.text.length>MAX_TEXT)return null;
      size+=bytes(n.text); if(size>MAX_BYTES)return null;
      next.set(p,file(n.text));
    }else next.set(p,dir());
  }
  if(next.get('/')?.kind!=='dir')return null;
  for(const p of next.keys())if(p!=='/'&&next.get(parent(p))?.kind!=='dir')return null;
  return next;
}
export class TerminalEngine {
  constructor({state}={}){
    this.nodes=restore(state)||new Map(baseEntries());
    this.home=HOME;
    this.cwd=this.nodes.get(state?.cwd)?.kind==='dir'?state.cwd:this.nodes.has(HOME)?HOME:'/';
    this.previous=this.cwd;
    this.history=Array.isArray(state?.history)?state.history.filter(s=>typeof s==='string'&&s.length<=8192).slice(-200):[];
    this.status=0;
  }
  serialize(){
    return {cwd:this.cwd,history:this.history.slice(),entries:Array.from(this.nodes,([p,n])=>[p,{...n}])};
  }
  resolve(path){
    if(path===undefined||path==='')throw Error('путь не указан');
    if(path.includes('\0'))throw Error('недопустимый путь');
    if(path==='~'||path.startsWith('~/'))path=HOME+path.slice(1);
    const stack=path.startsWith('/')?[]:splitPath(this.cwd);
    for(const seg of splitPath(path)){
      if(seg==='.')continue;
      if(seg==='..'){stack.pop();continue;}
      if(seg.length>255)throw Error('имя слишком длинное');
      stack.push(seg);
    }
    const p='/'+stack.join('/');if(p.length>1024)throw Error('путь слишком длинный');
    return p;
  }
  node(p){
    const n=this.nodes.get(p);if(!n)throw Error(p+': нет такого файла или каталога');
    return n;
  }
  read(p){
    const n=this.node(p); if(n.kind!=='file')throw Error(p+': это каталог');
    return n.text;
  }
  assertDir(p){
    if(this.node(p).kind!=='dir')throw Error(p+': это не каталог');
  }
  write(p,text){
    this.assertDir(parent(p));
    const old=this.nodes.get(p);
    if(old?.kind==='dir')throw Error(p+': это каталог');
    const total=bytes(text)+Array.from(this.nodes,([k,n])=>k!==p&&n.kind==='file'?bytes(n.text):0).reduce((a,b)=>a+b,0);
    if(text.length>MAX_TEXT||total>MAX_BYTES||(!old&&this.nodes.size>=MAX_NODES))throw Error('виртуальная файловая система заполнена');
    this.nodes.set(p,file(text));
  }
  children(path){
    return [...this.nodes.keys()].filter(p=>p!==path&&parent(p)===path)
      .sort((a,b)=>basename(a).localeCompare(basename(b)));
  }
  makeDir(p,recursive=false){
    const old=this.nodes.get(p);
    if(old){
      if(recursive&&old.kind==='dir')return;
      throw Error(p+': уже существует');
    }
    if(recursive&&!this.nodes.has(parent(p)))this.makeDir(parent(p),true);
    this.assertDir(parent(p));
    if(this.nodes.size>=MAX_NODES)throw Error('виртуальная файловая система заполнена');
    this.nodes.set(p,dir());
  }
  remove(p,recursive=false,force=false,onlyEmpty=false){
    if(!this.nodes.has(p)&&force)return;
    const n=this.node(p);
    if(p==='/'||within(this.cwd,p))throw Error(p+': нельзя удалить корневой или текущий каталог');
    if(onlyEmpty&&n.kind!=='dir')throw Error(p+': это не каталог');
    if(n.kind==='dir'&&!recursive&&!onlyEmpty)throw Error(p+': это каталог; нужен -r');
    if(onlyEmpty&&this.children(p).length)throw Error(p+': каталог не пуст');
    if(n.kind==='dir'&&recursive){for(const k of this.nodes.keys())if(within(k,p))this.nodes.delete(k);}
    else this.nodes.delete(p);
  }
  transfer(args,moving,recursive=false){
    needed(args,2); const dest=this.resolve(args.at(-1));const container=this.nodes.get(dest)?.kind==='dir';
    if(args.length>2&&!container)throw Error('для нескольких источников целью должен быть каталог');
    for(const source of args.slice(0,-1)){
      const src=this.resolve(source), node=this.node(src), dst=container?this.resolve(dest+'/'+basename(src)):dest;
      if(src==='/')throw Error('корневой каталог нельзя перенести или скопировать');
      if(src===dst||within(dst,src))throw Error('нельзя перенести или скопировать объект в самого себя');
      this.assertDir(parent(dst));
      const existing=this.nodes.get(dst);
      if(node.kind==='dir'&&!recursive&&!moving)throw Error(src+': это каталог; нужен -r');
      if(existing&&(existing.kind!==node.kind||(existing.kind==='dir'&&this.children(dst).length)))throw Error(dst+': несовместимая или непустая цель');
      const subtree=[...this.nodes].filter(([p])=>within(p,src));
      const staged=new Map(this.nodes);
      if(moving)for(const [p] of subtree)staged.delete(p);
      for(const [p,n] of subtree){
        const target=dst+p.slice(src.length); if(target.length>1024)throw Error('путь слишком длинный');
        staged.set(target,{...n});
      }
      let total=0;for(const n of staged.values())if(n.kind==='file')total+=bytes(n.text);
      if(staged.size>MAX_NODES||total>MAX_BYTES)throw Error('виртуальная файловая система заполнена');
      this.nodes=staged;
      if(moving&&within(this.cwd,src))this.cwd=dst+this.cwd.slice(src.length);
      if(moving&&within(this.previous,src))this.previous=dst+this.previous.slice(src.length);
    }
  }
  complete(input){
    input=String(input);
    if(input.length>8192)return {value:input,matches:[]};
    // Keep the unsplit prefix, honoring quoted names and escaped spaces.
    let quote='',start=0,command=true,escape=false;
    for(let i=0;i<input.length;i++){
      const c=input[i];
      if(escape){escape=false;continue;}
      if(c==='\\'&&quote!=="'"){escape=true;continue;}
      if((c==="'"||c==='"')&&(!quote||quote===c)){quote=quote?'':c;continue;}
      if(!quote&&'|;&<>'.includes(c)){start=i+1;command=!'< >'.includes(c);continue;}
      if(!quote&&/\s/.test(c)){
        if(i>start)command=false;
        start=i+1;
      }
    }
    const raw=input.slice(start);
    let part='',fragmentQuote='';
    for(let i=0;i<raw.length;i++){
      const c=raw[i];
      if(c==='\\'&&fragmentQuote!=="'"&&i+1<raw.length){
        const next=raw[i+1];
        if(!fragmentQuote||['"','\\','$'].includes(next)){part+=next;i++;continue;}
      }
      if((c==="'"||c==='"')&&(!fragmentQuote||fragmentQuote===c)){
        fragmentQuote=fragmentQuote?'':c;continue;
      }
      part+=c;
    }
    let matches;
    if(command&&!part.includes('/'))matches=Object.keys(COMMANDS).filter(n=>n.startsWith(part)).sort();
    else {
      const at=part.lastIndexOf('/'),prefix=at<0?'':part.slice(0,at+1),leaf=part.slice(at+1);
      let location;try{location=prefix?this.resolve(prefix):this.cwd;}catch{return {value:input,matches:[]};}
      if(this.nodes.get(location)?.kind!=='dir')return {value:input,matches:[]};
      matches=this.children(location).map(p=>({name:basename(p),dir:this.nodes.get(p).kind==='dir'}))
        .filter(p=>p.name.startsWith(leaf)&&(leaf.startsWith('.')||!p.name.startsWith('.')))
        .map(p=>prefix+p.name+(p.dir?'/':''));
    }
    if(!matches.length)return {value:input,matches};
    let common=matches[0]; for(const m of matches)while(!m.startsWith(common))common=common.slice(0,-1);
    if(matches.length>1&&common===part)return {value:input,matches};
    const insertion=matches.length===1?matches[0]:common;
    return {value:input.slice(0,start)+shellWord(insertion)+(matches.length===1&&!insertion.endsWith('/')?' ':''),matches};
  }
  execute(line){
    line=String(line??'').trim();
    if(!line)return {text:''};
    if(line.length>8192)return {text:'shell: команда слишком длинная\n',error:true};
    this.history.push(line);if(this.history.length>200)this.history.shift();
    let groups;
    try{
      groups=parse(tokenize(line));
    }catch(e){this.status=2;return {text:'shell: '+e.message+'\n',error:true};}
    let output='',clear=false;
    for(const {pipeline,connector} of groups){
      if((connector==='&&'&&this.status!==0)||(connector==='||'&&this.status===0))continue;
      let stdin='';
      for(const stage of pipeline){
        const env={HOME:this.home,PWD:this.cwd,USER:'guest',SHELL:'/bin/sh','?':String(this.status)};
        const [cmd,...args]=stage.words.map(token=>expand(token,env));
        try {
          if(stage.input)stdin=this.read(this.resolve(expand(stage.input,env)));
          const result=this.run(cmd,args,stdin);
          this.status=result.status??0;stdin=result.text??'';
          if(result.clear)clear=true;
          if(stage.output){
            const p=this.resolve(expand(stage.output.path,env));
            const previous=stage.output.append&&this.nodes.has(p)?this.read(p):'';
            this.write(p,previous+stdin);stdin='';
          }
        }catch(e){this.status=1;output+=cmd+': '+e.message+'\n';stdin='';}
      }
      output+=stdin;
      if(output.length>MAX_TEXT){output=output.slice(0,MAX_TEXT)+'\n[вывод сокращён]\n';break;}
    }
    return {text:output,...(this.status?{error:true}:{}),...(clear?{clear:true}:{})};
  }
  run(cmd,args,stdin){
    let text='',status=0;
    const resolved=s=>this.resolve(s);
    const stream=(paths)=>paths.length?paths.map(p=>p==='-'?stdin:this.read(resolved(p))).join(''):stdin;
    switch(cmd){
      case 'help':
        text=args.length?args.map(a=>member(COMMANDS,a)?a+' — '+COMMANDS[a]:'Нет справки: '+a).join('\n')+'\n':
          Object.entries(COMMANDS).map(([k,v])=>k.padEnd(9)+v).join('\n')+
          '\n\nСинтаксис: кавычки, |, >, >>, <, ;, &&, ||.\nПример: echo "привет" > notes.txt; cat notes.txt\n';break;
      case 'pwd': text=this.cwd+'\n';break;
      case 'ls': {
        const {opts,rest}=options(args,'alh');
        const paths=rest.length?rest:['.'];
        text=paths.map(raw=>{
          const p=resolved(raw),n=this.node(p);
          let items=n.kind==='dir'?this.children(p).filter(k=>opts.has('a')||!basename(k).startsWith('.')).map(k=>[basename(k),this.nodes.get(k)]):[[raw,n]];
          if(n.kind==='dir'&&opts.has('a'))items=[['.',dir()],['..',dir()],...items];
          const heading=paths.length>1&&n.kind==='dir'?raw+':\n':'';
          const render=([name,entry])=>{
            if(!opts.has('l'))return name+(entry.kind==='dir'&&name!=='.'&&name!=='..'?'/':'');
            const size=entry.kind==='dir'?0:bytes(entry.text);
            const readable=opts.has('h')&&size>=1024?(size/1024).toFixed(1)+'K':String(size);
            return (entry.kind==='dir'?'drwxr-xr-x':'-rw-r--r--')+'  guest  '+readable.padStart(6)+'  '+name;
          };
          return heading+(items.length?items.map(render).join(opts.has('l')?'\n':'  ')+'\n':'');
        }).join(paths.length>1?'\n':'');break;
      }
      case 'cd': {
        if(args.length>1)throw Error('слишком много аргументов');
        const target=args[0]==='-'?this.previous:resolved(args[0]??'~');
        this.assertDir(target);this.previous=this.cwd;this.cwd=target;if(args[0]==='-')text=this.cwd+'\n';break;
      }
      case 'mkdir': {
        const {opts,rest}=options(args,'p');needed(rest);for(const a of rest)this.makeDir(resolved(a),opts.has('p'));break;
      }
      case 'rmdir': {
        const {opts,rest}=options(args,'p');needed(rest);for(const a of rest){
          let p=resolved(a);this.remove(p,false,false,true);
          if(opts.has('p'))while((p=parent(p))!=='/')this.remove(p,false,false,true);
        }break;
      }
      case 'touch': {
        const {rest}=options(args);needed(rest);for(const a of rest){const p=resolved(a);if(!this.nodes.has(p))this.write(p,'');}break;
      }
      case 'cat': text=stream(args[0]==='--'?args.slice(1):args);break;
      case 'echo': text=(args[0]==='-n'?args.slice(1).join(' '):args.join(' ')+'\n');break;
      case 'cp': {
        const {opts,rest}=options(args,'rR');this.transfer(rest,false,opts.has('r')||opts.has('R'));break;
      }
      case 'mv': this.transfer(options(args).rest,true);break;
      case 'rm': {
        const {opts,rest}=options(args,'rRf');if(!opts.has('f'))needed(rest);
        for(const a of rest)this.remove(resolved(a),opts.has('r')||opts.has('R'),opts.has('f'));
        break;
      }
      case 'tree': {
        if(args.length>1)throw Error('укажи не более одного каталога');
        const root=resolved(args[0]??'.');this.assertDir(root);
        const out=[args[0]??'.'];
        const walk=(d,prefix)=>{const list=this.children(d).filter(p=>!basename(p).startsWith('.'));
          list.forEach((p,i)=>{const last=i===list.length-1,n=this.nodes.get(p);out.push(prefix+(last?'└── ':'├── ')+basename(p)+(n.kind==='dir'?'/':''));if(n.kind==='dir')walk(p,prefix+(last?'    ':'│   '));});
        };walk(root,'');text=pushLines(out);break;
      }
      case 'head':case 'tail': {
        let n=10;let rest=args;
        if(args[0]==='-n'){needed(args,2);n=Number(args[1]);rest=args.slice(2);}
        else if(/^-[0-9]+$/.test(args[0]??'')){n=Number(args[0].slice(1));rest=args.slice(1);}
        if(!Number.isSafeInteger(n)||n<0)throw Error('нужно неотрицательное число строк');
        if(rest[0]==='--')rest=rest.slice(1);
        const s=stream(rest),ls=lines(s), selection=cmd==='head'?ls.slice(0,n):n===0?[]:ls.slice(-n);
        text=selection.join('\n');
        if(selection.length&&(s.endsWith('\n')||(cmd==='head'&&selection.length<ls.length)))text+='\n';
        break;
      }
      case 'wc':{
        const {opts,rest}=options(args,'lwc');
        const count=s=>[(s.match(/\n/g)||[]).length,s.trim()?s.trim().split(/\s+/).length:0,bytes(s)];
        const files=rest.length?rest:['-'];const sum=[0,0,0];
        const show=(columns,name)=>columns.filter((_,i)=>!opts.size||opts.has('lwc'[i])).join('  ')+(name?'  '+name:'');
        const result=files.map(name=>{
          const values=count(stream([name]));values.forEach((v,i)=>sum[i]+=v);return show(values,name==='-'&&files.length===1?'':name);
        });
        if(files.length>1)result.push(show(sum,'total'));text=pushLines(result);break;
      }
      case 'grep':{
        const {opts,rest}=options(args,'inFv');needed(rest);
        // Literal search, intentionally no JS regex evaluation on untrusted input.
        const pattern=opts.has('i')?rest[0].toLocaleLowerCase():rest[0];
        const files=rest.slice(1);const list=files.length?files:['-'];const matches=[];
        for(const name of list)lines(stream([name])).forEach((s,i)=>{
          const found=(opts.has('i')?s.toLocaleLowerCase():s).includes(pattern);
          if(found!==opts.has('v'))matches.push((list.length>1?name+':':'')+(opts.has('n')?(i+1)+':':'')+s);
        });
        text=pushLines(matches);status=matches.length?0:1;break;
      }
      case 'sort':{
        const {opts,rest}=options(args,'ru');let ls=lines(stream(rest)).sort();
        if(opts.has('r'))ls.reverse();if(opts.has('u'))ls=[...new Set(ls)];text=pushLines(ls);break;
      }
      case 'uniq':{
        const {opts,rest}=options(args,'c');const groups=[];
        for(const line of lines(stream(rest))){const prev=groups.at(-1);if(prev&&prev.line===line)prev.n++;else groups.push({line,n:1});}
        text=pushLines(groups.map(({line,n})=>opts.has('c')?String(n).padStart(4)+' '+line:line));break;
      }
      case 'date':text=new Date().toString()+'\n';break;
      case 'whoami':text='guest\n';break;
      case 'uname':{const {opts}=options(args,'as');text=(opts.has('a')?'Linux web-terminal 1.0.0 browser JS (симулятор)':'Linux')+'\n';break;}
      case 'hostname':text='web-terminal\n';break;
      case 'history':text=pushLines(this.history.map((h,i)=>String(i+1).padStart(4)+'  '+h));break;
      case 'clear':return {text:'',clear:true};
      case 'true':break;
      case 'false':status=1;break;
      default:throw Error('команда не найдена. Введи help.');
    }
    return {text,status};
  }
}
