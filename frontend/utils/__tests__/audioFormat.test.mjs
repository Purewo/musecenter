import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Server } from 'node:net';
import { createServer } from 'vite';
// Production module loading and HTTP-free fixtures only; listening is forbidden.
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('listener forbidden'); };
const loader = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true,entries:[]}});
let cases=0;
try {
    const { songAudioFormat } = await loader.ssrLoadModule('/utils/formatters.ts');
    const { mapApiSongToSong } = await loader.ssrLoadModule('/utils/apiClient.ts');
    for (const [input, expected] of [
        [{audioFormat:'FLAC',codec:'mp3'},'FLAC'], [{audioFormat:'M4A',audioFormatSource:'filename'},'M4A'],
        [{codec:' MP3 '},'MP3'], [{codec:'wave'},'WAV'], [{codec:'mp4'},'M4A'], [{codec:'aif'},'AIFF'],
        [{audioFormat:null,codec:'flac'},null], [{audioFormat:'unknown',codec:'flac'},null],
        [{},null], [{codec:null},null], [{codec:'constructor'},null], [{codec:'toString'},null],
        [{codec:'/api/player/stream?id=300.flac'},null], [{audioFormat:'https://fixture.invalid/a.mp3?signature=x'},null],
        [{codec:'blob:fixture'},null], [{codec:'SQ'},null], [{codec:'95.3 MB'},null], [{audioFormat:123},null],
    ]) {
        assert.equal(songAudioFormat(input),expected);cases++;
        const api={id:'fixture',title:'Synthetic',artist:'Fixture',album:'Test',duration:20,playUrl:'/api/player/stream?id=fixture',...input};
        const mapped=mapApiSongToSong(api);
        assert.equal(mapped.audioFormat,expected); assert.equal(mapped.url,api.playUrl);assert.equal(mapped.codec,input.codec);cases++;
    }
    const source=fs.readFileSync('components/SongInfoModal.tsx','utf8');
    assert.ok(!source.includes("song.url.split"));assert.ok(!source.includes("{path ||"));
    assert.ok(source.includes('sourceInfo.label'));assert.ok(source.includes('apiClient.updateSongMetadata(id, patch)'));
    console.log(JSON.stringify({passed:cases,source_audit:true,browser_started:false,listener_started:false}));
} finally {await loader.close();Server.prototype.listen=listen;}
