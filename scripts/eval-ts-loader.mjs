import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveTs(specifier, parentURL) {
  const candidates = [];
  if (specifier.startsWith('@/')) {
    candidates.push(path.join(root, specifier.slice(2)));
  } else if (specifier.startsWith('.') && parentURL) {
    candidates.push(path.resolve(path.dirname(fileURLToPath(parentURL)), specifier));
  } else {
    return null;
  }
  for (const base of candidates) {
    for (const ext of ['', '.ts', '.tsx', '.js', '.mjs']) {
      const full = base.endsWith(ext) && ext ? base : `${base}${ext}`;
      if (fs.existsSync(full) && fs.statSync(full).isFile()) return pathToFileURL(full).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  const mapped = resolveTs(specifier, context.parentURL);
  if (mapped) return { url: mapped, shortCircuit: true };
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && (url.endsWith('.ts') || url.endsWith('.tsx'))) {
    const source = fs.readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        esModuleInterop: true,
      },
      fileName: fileURLToPath(url),
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  }
  return nextLoad(url, context);
}
