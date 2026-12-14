import {test} from 'node:test';
import assert from 'node:assert/strict';
import {campaignTrials} from './studio-campaign-trials.mjs';
test('offline core campaigns terminate with valid entities and scores',()=>{for(const warWeariness of [0,1]){const r=campaignTrials({warWeariness});assert.equal(r.passed,r.count,JSON.stringify(r.failures));}});
test('seeded core campaign outcomes replay exactly',()=>{assert.deepEqual(campaignTrials({count:4}),campaignTrials({count:4}));});
