import test from'node:test';import assert from'node:assert/strict';import{selectionState,toggleSelection}from'../extension/selection.js';
test('group toggles all of its tabs without selecting tabs in other groups',()=>{const next=toggleSelection([1,2],new Set([3]));assert.deepEqual([...next],[3,1,2]);assert.deepEqual([...toggleSelection([1,2],next)],[3]);});
test('partial group shows mixed state; next click selects remaining group tabs',()=>{const selected=new Set([1]);assert.deepEqual(selectionState([1,2],selected),{checked:false,indeterminate:true});assert.deepEqual(selectionState([1,2],toggleSelection([1,2],selected)),{checked:true,indeterminate:false});});
test('filtered bulk selection only touches visible tabs and preserves hidden choices',()=>{const selected=new Set([3]);assert.deepEqual([...toggleSelection([1],selected)],[3,1]);assert.deepEqual([...toggleSelection([1],new Set([1,3]))],[3]);assert.deepEqual(selectionState([],selected),{checked:false,indeterminate:false});});

