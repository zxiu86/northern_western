import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PagedByteSink, StreamingVideoMuxer } from './StreamMuxer';

test('StreamMuxer module stays free of Three.js and DOM globals', () => {
  const content = fs.readFileSync(path.resolve('src/rendering/StreamMuxer.ts'), 'utf-8');
  assert.equal(/from\s+['"]three/.test(content), false);
  assert.equal(/\b(window|document)\b/.test(content), false);
});

test('PagedByteSink handles sequential writes, page-straddling writes, and random header patches', async () => {
  const sink = new PagedByteSink(16);

  // Reserve space at 0..8, write sequential body from offset 8 across page boundary (bytes 8..39)
  const body = new Uint8Array(32);
  for (let i = 0; i < body.length; i++) body[i] = (i + 10) & 0xff;
  sink.write(body, 8);
  assert.equal(sink.getByteLength(), 40);
  assert.equal(sink.getPageCount(), 3);

  // Patch header box back at offset 2..6 (simulates MP4/WebM finalize box size patch)
  const headerPatch = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]);
  sink.write(headerPatch, 2);
  assert.equal(sink.getByteLength(), 40);

  const blob = sink.toBlob('application/octet-stream');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(bytes.byteLength, 40);
  assert.deepEqual(Array.from(bytes.slice(0, 8)), [0, 0, 0xaa, 0xbb, 0xcc, 0xdd, 0, 0]);
  assert.deepEqual(Array.from(bytes.slice(8, 40)), Array.from(body));

  sink.clear();
  assert.equal(sink.getByteLength(), 0);
});

test('StreamingVideoMuxer produces non-empty WebM and MP4 Blobs across paged StreamTarget', () => {
  const webmMuxer = new StreamingVideoMuxer({
    capability: {
      format: 'webm',
      supported: true,
      mimeType: 'video/webm;codecs=vp8',
      codecString: 'vp8',
      muxerCodec: 'V_VP8',
      backend: 'webcodecs',
    },
    width: 640,
    height: 360,
    fps: 30,
    expectedVideoChunks: 4,
    pageSize: 64,
  });

  webmMuxer.addVideoChunkRaw(new Uint8Array([1, 2, 3, 4, 5]), 'key', 0, 33333, {
    decoderConfig: { codec: 'vp8', codedWidth: 640, codedHeight: 360 },
  });
  webmMuxer.addVideoChunkRaw(new Uint8Array([6, 7, 8, 9]), 'delta', 33333, 33333);
  const webmOut = webmMuxer.finalize('video/webm;codecs=vp8');
  assert.ok(webmOut.byteSize > 64);
  assert.equal(webmOut.blob.size, webmOut.byteSize);
  webmMuxer.dispose();

  const mp4Muxer = new StreamingVideoMuxer({
    capability: {
      format: 'mp4',
      supported: true,
      mimeType: 'video/mp4;codecs=avc1.640028',
      codecString: 'avc1.640028',
      muxerCodec: 'avc',
      backend: 'webcodecs',
    },
    width: 640,
    height: 360,
    fps: 30,
    expectedVideoChunks: 2,
    pageSize: 128,
  });

  mp4Muxer.addVideoChunkRaw(new Uint8Array([0, 0, 0, 2, 0x65, 0x88]), 'key', 0, 33333, {
    decoderConfig: {
      codec: 'avc1.640028',
      codedWidth: 640,
      codedHeight: 360,
      description: new Uint8Array([1, 100, 0, 40, 255, 225, 0, 4, 103, 100, 0, 40, 1, 0, 2, 104, 238]),
    },
  });
  mp4Muxer.addVideoChunkRaw(new Uint8Array([0, 0, 0, 2, 0x41, 0x9a]), 'delta', 33333, 33333);
  const mp4Out = mp4Muxer.finalize('video/mp4;codecs=avc1.640028');
  assert.ok(mp4Out.byteSize > 128);
  assert.equal(mp4Out.blob.size, mp4Out.byteSize);
  mp4Muxer.dispose();
});
