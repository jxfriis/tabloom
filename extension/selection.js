export function selectionState(ids,selected){const count=ids.filter(id=>selected.has(id)).length;return{checked:ids.length>0&&count===ids.length,indeterminate:count>0&&count<ids.length};}
export function toggleSelection(ids,selected){const next=new Set(selected),all=ids.length>0&&ids.every(id=>next.has(id));for(const id of ids)all?next.delete(id):next.add(id);return next;}
