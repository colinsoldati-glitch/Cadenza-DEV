import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const src=readFileSync(new URL('../js/config.js',import.meta.url),'utf8');
const env=readFileSync(new URL('../js/firebase-environment.js',import.meta.url),'utf8');
const conf=JSON.parse(env.slice(env.indexOf('Object.freeze(')+14,env.lastIndexOf(');')));
const guard=src.slice(src.indexOf('const allowedDevHosts'),src.indexOf('const app = initializeApp(DEV_FIREBASE_CONFIG);')+'const app = initializeApp(DEV_FIREBASE_CONFIG);'.length);
function execute(host,dev,overrides={}) {
 let calls=0;const config={...conf,...overrides};
 const context={location:{hostname:host},window:{CADENZA_DEV:dev},DEV_FIREBASE_CONFIG:config,document:{createElement:()=>({style:{}}),body:{replaceChildren(){}}},initializeApp(c){calls++;assert.equal(c.projectId,'quatuorsync');}};
 try{vm.runInNewContext(guard,context);return {calls,blocked:false};}catch(e){assert.match(e.message,/isolation check failed/);return {calls,blocked:true};}
}
test('DEV connects only to quatuorsync on the approved hostname',()=>{assert.deepEqual(execute('dev.cadenzaapp.ch',true),{calls:1,blocked:false});});
test('production and unknown hosts cannot initialize Firebase',()=>{for(const h of ['cadenzaapp.ch','www.cadenzaapp.ch','colinsoldati-glitch.github.io','random.netlify.app'])assert.deepEqual(execute(h,true),{calls:0,blocked:true});});
test('missing DEV flag or different Firebase project fails closed',()=>{assert.deepEqual(execute('dev.cadenzaapp.ch',false),{calls:0,blocked:true});for(const o of [{projectId:'cadenza-dad79'},{databaseURL:'https://cadenza-dad79-default-rtdb.firebaseio.com'},{authDomain:'cadenza-dad79.firebaseapp.com'},{messagingSenderId:'wrong'}])assert.deepEqual(execute('dev.cadenzaapp.ch',true,o),{calls:0,blocked:true});});
