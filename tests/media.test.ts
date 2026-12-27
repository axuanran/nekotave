import { test } from 'node:test'
import assert from 'node:assert/strict'
import { artwork, parseLyrics } from '../plugins/web/media.ts'

test('LRC 时间排序、重复时间标签、偏移和空歌词', () => {
  assert.deepEqual(parseLyrics('[offset:250]\n[00:02.50][00:03.5]副歌\n[00:01.250]开头'),
    [{at:1,text:'开头'},{at:2.25,text:'副歌'},{at:3.25,text:'副歌'}])
  assert.deepEqual(parseLyrics(null),[])
  assert.deepEqual(parseLyrics('[ar:歌手]\n无时间信息'),[])
})
test('封面限制 MIME 和大小', () => {
  const data = Uint8Array.of(1)
  assert.equal(artwork({data,format:'image/png'}),'data:image/png;base64,AQ==')
  assert.equal(artwork({data,format:'image/svg+xml'}),null)
  assert.equal(artwork({data:new Uint8Array(2097153),format:'image/jpeg'}),null)
})
