import typescript from '@rollup/plugin-typescript';
import {nodeResolve} from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import copy from 'rollup-plugin-copy';
const TEST_VAULT = 'test-vault/.obsidian/plugins/obsidian-discordrpc';

export default {
  input: 'src/main.ts',
  output: {
    dir: 'dist/',
    sourcemap: 'inline',
    format: 'cjs',
    exports: 'default'
  },
  external: ['obsidian', 'electron', 'net', 'events', 'timers'],
  plugins: [
    nodeResolve({browser: true,preferBuiltins: false}),
    // Explicit include: the default tsconfig-based filter skips src/*.ts on some Windows paths
    typescript({ include: ['src/**/*.ts'] }),
    // register-scheme is an optional native module of discord-rpc. If bundled, its
    // require gets hoisted out of discord-rpc's try/catch and main.js throws on load.
    commonjs({ ignore: ['register-scheme'] }),
    copy({
      targets: [
        { src: 'dist/main.js', dest: TEST_VAULT },
        { src: ['manifest.json', 'styles.css'], dest: TEST_VAULT }
      ], flatten: true
    })
  ]
};