'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
if (!/^<!doctype html>/i.test(html.trimStart())) throw new Error('index.html must begin with a doctype.');
if (!/<html\b[^>]*\blang="en"/i.test(html)) throw new Error('index.html must declare a document language.');
if (!/<\/html>\s*$/i.test(html)) throw new Error('index.html must have a closing html element.');

const inlineScripts = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1])
    .filter(script => script.trim());
if (inlineScripts.length === 0) throw new Error('Expected application scripts in index.html.');
inlineScripts.forEach((script, index) => {
    new vm.Script(script, { filename: `index.html:inline-script-${index + 1}` });
});

function checkJavaScript(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const filePath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            checkJavaScript(filePath);
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            new vm.Script(fs.readFileSync(filePath, 'utf8'), { filename: filePath });
        }
    }
}

for (const directory of ['api', 'server', 'scripts', 'test']) {
    checkJavaScript(directory);
}

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
if (new Set(ids).size !== ids.length) throw new Error('index.html contains duplicate element IDs.');
const idSet = new Set(ids);
for (const [, id] of html.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
    if (!idSet.has(id)) throw new Error(`Script references missing element ID: ${id}`);
}

const functionNames = new Set([...inlineScripts.join('\n').matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)]
    .map(match => match[1]));
for (const [, name] of html.matchAll(/\bon(?:click|change|submit)="\s*([A-Za-z_$][\w$]*)\s*\(/g)) {
    if (!functionNames.has(name)) throw new Error(`Event handler references missing function: ${name}`);
}

for (const [, src] of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)) {
    if (!src.startsWith('https://') && !fs.existsSync(path.join(process.cwd(), src))) {
        throw new Error(`HTML references missing script: ${src}`);
    }
}
