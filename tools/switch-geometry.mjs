import assert from 'node:assert/strict';

// CDP exposes the painted pseudo-element box, including its checked transform.
async function switchInsets(call, selector) {
  await call('DOM.enable');
  const { root } = await call('DOM.getDocument');
  const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { node } = await call('DOM.describeNode', { nodeId });
  const thumb = node.pseudoElements.find(element => element.pseudoType === 'before');
  const box = async backendNodeId => (await call('DOM.getBoxModel', { backendNodeId })).model.border;
  const outer = await box(node.backendNodeId), inner = await box(thumb.backendNodeId);
  return [inner[1]-outer[1], outer[5]-inner[5], Math.min(inner[0]-outer[0], outer[2]-inner[2])];
}

export async function assertSwitchCentered(call, selector) {
  const gaps = await switchInsets(call, selector);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 1, JSON.stringify(gaps));
}
