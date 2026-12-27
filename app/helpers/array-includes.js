import { get } from '@ember/object';
import { helper } from '@ember/component/helper';

export function arrayIncludes([haystack, needle]) {
  if ( !haystack ) {
    return;
  }

  // Consume collection changes without assigning to a helper during render.
  get(haystack, '[]');
  return haystack.includes(needle);
}

export default helper(arrayIncludes);
