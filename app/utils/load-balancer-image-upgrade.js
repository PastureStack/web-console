// Automatic upgrades must stay on the same repository and move forward.
// Custom tags and digest pins require an explicit image edit by the operator.
function stableImage(value) {
  if ( typeof value !== 'string' ) {
    return null;
  }

  let image = value.replace(/^docker:/, '');
  let match = image.match(/^([^\s@]+):v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/);
  if ( !match ) {
    return null;
  }

  let version = match[2].split('.').map(Number);
  if ( !version.every(Number.isSafeInteger) ) {
    return null;
  }

  return {image, repository: match[1], version};
}

export function loadBalancerUpgradeImage(current, configured) {
  let from = stableImage(current);
  let to = stableImage(configured);
  if ( !from || !to || from.repository !== to.repository ) {
    return null;
  }

  for (let index = 0; index < from.version.length; index++) {
    if ( to.version[index] !== from.version[index] ) {
      return to.version[index] > from.version[index] ? 'docker:' + to.image : null;
    }
  }

  return null;
}
