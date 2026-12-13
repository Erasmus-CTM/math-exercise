// ctm-stack, the extension that holds the Maxima runtime the equivalence reasoning cells grade in: where it is installed for the tests, and test
// projects that render with it.
import { cpSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// CTM_STACK_EXTENSION (an _extensions/ctm-stack folder), else the installation in this repository (`quarto add` of a ctm-stack checkout at the
// commit of .github/pins.json installs it under _extensions/ctm-stack). Null when there is none.
const extensions = fileURLToPath(new URL('../../_extensions/', import.meta.url));
function locate() {
  if (process.env.CTM_STACK_EXTENSION) return process.env.CTM_STACK_EXTENSION;
  const candidates = [join(extensions, 'ctm-stack'),
    ...(existsSync(extensions) ? readdirSync(extensions).map(owner => join(extensions, owner, 'ctm-stack')) : [])];
  return candidates.find(dir => existsSync(join(dir, 'native', 'equiv-assets.lua'))) || null;
}
export const ctmStack = locate();
// The staged runtime package (stage-native.py): CTM_STACK_NATIVE_PACKAGE, else none.
export const runtimePackage = process.env.CTM_STACK_NATIVE_PACKAGE && existsSync(join(process.env.CTM_STACK_NATIVE_PACKAGE, 'package.json'))
  ? process.env.CTM_STACK_NATIVE_PACKAGE : null;
// What a test that builds a page with an equiv cell needs; the reason to skip it otherwise.
export const skipReason = !ctmStack ? 'ctm-stack is not installed (CTM_STACK_EXTENSION)' : !runtimePackage ? 'no staged runtime package (CTM_STACK_NATIVE_PACKAGE)' : false;

// Copies ctm-stack into a test project's _extensions (or an owner folder), as `quarto add` does.
export function install(dir, owner = '') {
  if (!ctmStack) throw new Error('ctm-stack is not installed: set CTM_STACK_EXTENSION to its _extensions/ctm-stack folder.');
  const target = join(dir, '_extensions', owner, 'ctm-stack');
  cpSync(ctmStack, target, { recursive: true });
  return target;
}
