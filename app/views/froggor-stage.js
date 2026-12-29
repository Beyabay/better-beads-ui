/**
 * @import { Moment } from '../utils/froggor.js'
 * @import { Catalog } from '../data/catalog.js'
 */
import { freshFroggorPicture, takeMoment } from '../utils/froggor.js';
import { isDoneStatus } from '../utils/status.js';

/**
 * What Froggor does when an issue gets another status: he eats a closed one,
 * and an issue that comes back gives him the hiccups.
 *
 * @param {string} id
 * @param {string} status - The new one.
 * @param {Catalog} open - The open issues before the change.
 * @returns {Moment | null}
 */
export function momentFor(id, status, open) {
  const was_open = open.get(id) !== undefined;
  if (isDoneStatus(status) !== was_open) {
    return null;
  }
  if (!was_open) {
    return 'hiccup';
  }
  return open.issues.length === 1 ? 'all-done' : 'eat';
}

/**
 * The Froggor beside the name of the project jumps when he is poked.
 *
 * @param {HTMLImageElement} picture
 */
export function makePokable(picture) {
  picture.addEventListener('click', () => {
    if (takeMoment('small-boing') > 0) {
      picture.src = freshFroggorPicture('small-boing');
    }
  });
}

/**
 * The place at the bottom of the screen where Froggor shows up for a moment,
 * and where he waits while there is no connection.
 *
 * @param {HTMLElement} mount_element
 */
export function createFroggorStage(mount_element) {
  const moment = createSpot('froggor-moment');
  const offline = createSpot('offline-sign');
  offline.setAttribute('role', 'status');

  /**
   * @param {string} class_name
   */
  function createSpot(class_name) {
    const el = document.createElement('div');
    el.className = class_name;
    // A popover is on top of an open dialog.
    el.popover = 'manual';
    el.hidden = true;
    mount_element.appendChild(el);
    return el;
  }

  /**
   * @param {HTMLElement} spot
   * @param {string} name
   * @param {string} [text]
   */
  function show(spot, name, text = '') {
    const picture = document.createElement('img');
    picture.src = freshFroggorPicture(name);
    picture.alt = '';
    spot.replaceChildren(picture, text);
    if (spot.hidden) {
      spot.hidden = false;
      spot.showPopover?.();
    }
  }

  /**
   * @param {HTMLElement} spot
   */
  function hide(spot) {
    spot.hidePopover?.();
    spot.hidden = true;
    spot.replaceChildren();
  }

  return {
    /**
     * @param {Moment} name
     */
    play(name) {
      const length_ms = takeMoment(name);
      if (length_ms > 0) {
        show(moment, name);
        setTimeout(() => hide(moment), length_ms);
      }
    },
    /**
     * @param {boolean} is_offline
     */
    setOffline(is_offline) {
      if (is_offline) {
        show(offline, 'offline', 'Not connected. Trying again…');
      } else {
        hide(offline);
      }
    }
  };
}
