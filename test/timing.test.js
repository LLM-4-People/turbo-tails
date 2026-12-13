import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameSteps, fromSeed } from '../public/math.js'
import { hz } from '../public/track.js'

function clock(rate, phase, precision) {
  let total=0,acc=0,last=0,duplicates=0,worst=0
  const noise=fromSeed(3211)
  for(let i=1;i<=Math.round(rate*24);i++) {
    const time=i*1000/rate-phase + noise()-.5
    const now=Math.round(time/precision)*precision
    const elapsed=Math.min(.25,Math.max(0,now-last)/1000)
    acc+=elapsed
    const n=frameSteps(elapsed*hz,acc*hz)
    acc-=n/hz
    last=now
    if(i>1 && !n)duplicates++
    total+=n
    worst=Math.max(worst,Math.abs(total-now*hz/1000))
  }
  return {worst,duplicates}
}

test('rounded 60 Hz timestamps do not produce a repeating hitch',()=>{
  for(const precision of [.1,1])for(let i=0;i<60;i++){
    const {worst,duplicates}=clock(60,i*1000/(60*60),precision)
    assert.equal(duplicates,0)
    assert.ok(worst<.8)
  }
})

test('fractional, mobile and high refresh displays stay within one fixed tick of wall time',()=>{
  for (const rate of [24,30,45,50,59.94,60.1,72,90,120,144,165,240]){
    const {worst}=clock(rate,3,.1)
    assert.ok(worst<.8,rate+' Hz')
  }
  assert.equal(frameSteps(0,-.6),0)
  assert.equal(frameSteps(15,15),15)
})
