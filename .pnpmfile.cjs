// EZD-3093: clipper2-js 0.9.0 (the polygon clipper three-edge-projection peers) declares @angular/common and
// @angular/core 15 as peers but never imports them, so pnpm would install Angular, rxjs and zone.js for nothing.
// The hook drops those two peers from that one version at resolution time (docs/architecture.md, clipper2-js row).
// It reads and changes nothing else.
function readPackage(pkg) {
  if (pkg.name === 'clipper2-js' && pkg.version === '0.9.0' && pkg.peerDependencies) {
    delete pkg.peerDependencies['@angular/common'];
    delete pkg.peerDependencies['@angular/core'];
  }
  return pkg;
}

module.exports = { hooks: { readPackage } };
