'use strict';

const content = window.cardContent;
const byId = (id) => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

document.title = content.pageTitle;
document.querySelectorAll('[data-copy]').forEach((element) => {
  const keys = element.dataset.copy.split('.');
  element.textContent = keys.reduce((value, key) => value[key], content);
});

const togetherStart = new Date(`${content.togetherSince}T00:00:00Z`);
if (Number.isFinite(togetherStart.valueOf()) && togetherStart.toISOString().slice(0, 10) === content.togetherSince) {
  const counter = byId('together-days');
  const calendar = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: 'numeric', day: 'numeric',
  });
  const numbers = new Intl.NumberFormat('ru-RU');
  const plurals = new Intl.PluralRules('ru');
  const dayWords = { one: 'день', few: 'дня', many: 'дней' };

  function updateTogetherDays() {
    const parts = Object.fromEntries(calendar.formatToParts(new Date()).map(({ type, value }) => [type, value]));
    const today = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
    const days = Math.max(0, (today - togetherStart.valueOf()) / 86_400_000);
    counter.textContent = `${numbers.format(days)} ${dayWords[plurals.select(days)]} вместе`;
  }

  updateTogetherDays();
  window.setInterval(updateTogetherDays, 30_000);
  window.addEventListener('pageshow', updateTogetherDays);
  document.addEventListener('visibilitychange', updateTogetherDays);
}

const planList = byId('plan-list');
const planTemplate = byId('plan-template');
content.plans.cards.forEach((plan) => {
  const entry = planTemplate.content.cloneNode(true);
  const art = entry.querySelector('.plan-art');
  art.dataset.art = plan.art;
  if (plan.poster) {
    const poster = document.createElement('img');
    poster.alt = '';
    poster.decoding = 'async';
    poster.draggable = false;
    poster.loading = 'lazy';
    poster.dataset.later = `assets/plans/${encodeURIComponent(plan.poster)}`;

    art.append(poster);
  } else {
    art.append(document.createElement('span'), document.createElement('span'));
  }
  entry.querySelector('h3').textContent = plan.title;
  entry.querySelector('p').textContent = plan.note;
  entry.querySelector('.plan-type').textContent = plan.type;
  entry.querySelector('.plan-author').textContent = plan.author;
  planList.append(entry);
});

function setupPlanScroller() {
  const controls = byId('plan-controls');
  const bar = byId('plan-scrollbar');
  const thumb = bar.querySelector('.plan-thumb');
  const prev = byId('plan-prev');
  const next = byId('plan-next');
  const count = planList.children.length;
  let visible, last, travel, thumbTravel, announced;
  let first = 0;
  let target, drag;

  function progress() {
    return travel ? Math.max(0, Math.min(1, planList.scrollLeft / travel)) : 0;
  }

  function sync() {
    // The browser may re-snap before ResizeObserver measures a new layout.
    if (planList.scrollWidth - planList.clientWidth !== travel) return;
    const fraction = progress();
    first = Math.round(fraction * last);
    if (target !== undefined && Math.abs(fraction * last - target) < .01) target = undefined;
    thumb.style.transform = 'translateX(' + fraction * thumbTravel + 'px)';
    if (announced === first) return;
    announced = first;
    bar.setAttribute('aria-valuenow', first + 1);
    bar.setAttribute('aria-valuetext', `${first + 1}–${first + visible} из ${count}`);
    prev.disabled = first === 0;
    next.disabled = first === last;
  }

  function measure() {
    const position = target ?? first;
    const atEnd = last > 0 && position === last;
    visible = Math.min(count, Number(getComputedStyle(planList).getPropertyValue('--visible')));
    last = count - visible;
    travel = planList.scrollWidth - planList.clientWidth;
    target = undefined;
    controls.hidden = !last;
    planList.classList.toggle('is-scrollable', last > 0);
    if (!last) return;
    planList.scrollLeft = atEnd ? travel : Math.min(position, last) * travel / last;
    bar.setAttribute('aria-valuemax', last + 1);
    bar.style.setProperty('--size', `${visible / count * 100}%`);
    thumbTravel = bar.getBoundingClientRect().width - thumb.getBoundingClientRect().width;
    announced = undefined;
    sync();
  }

  function show(index) {
    if (!last) return;
    // Consecutive key presses build on the destination even mid-animation.
    target = Math.min(last, Math.max(0, index));
    planList.scrollTo({
      left: target * travel / last,
      behavior: reducedMotion.matches ? 'instant' : 'smooth',
    });
  }

  // Touch swipes and trackpad scrolling stay native. The lower grip moves in
  // the opposite direction to a mouse dragging the cards themselves.
  function startDrag(event) {
    const source = event.currentTarget;
    if (!last || drag || !event.isPrimary || event.button !== 0) return;
    target = undefined;
    if (source === planList && event.pointerType !== 'mouse') return;
    const rect = thumb.getBoundingClientRect();
    const scale = source === planList ? -1 : travel / (bar.clientWidth - rect.width);
    const x = source === bar && event.target !== thumb ? rect.left + rect.width / 2 : event.clientX;
    drag = { id: event.pointerId, x, left: planList.scrollLeft, scale };
    if (event.pointerType !== 'mouse') drag.tapX = event.clientX;
    source.setPointerCapture(event.pointerId);
    planList.classList.add('is-dragging');
    moveDrag(event);
  }

  function moveDrag(event) {
    if (drag?.id !== event.pointerId) return;
    // Wait for horizontal intent or a tap, so a vertical swipe can scroll the page.
    if (drag.tapX !== undefined && event.type !== 'pointerup' && Math.abs(event.clientX - drag.tapX) < 8) return;
    drag.tapX = undefined;
    planList.scrollLeft = drag.left + (event.clientX - drag.x) * drag.scale;
  }

  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    const nearest = Math.round(progress() * last);
    planList.classList.remove('is-dragging');
    show(nearest);
  }

  for (const source of [planList, bar]) {
    source.addEventListener('pointerdown', startDrag);
    source.addEventListener('pointermove', moveDrag);
    source.addEventListener('lostpointercapture', endDrag);
    source.addEventListener('keydown', (event) => {
      if (!last || event.altKey || event.ctrlKey || event.metaKey) return;
      const position = target ?? first;
      const keys = { ArrowLeft: position - 1, ArrowRight: position + 1, Home: 0, End: last,
        PageUp: position - visible, PageDown: position + visible };
      if (!(event.key in keys)) return;
      event.preventDefault();
      show(keys[event.key]);
    });
  }
  bar.addEventListener('pointerup', moveDrag);
  prev.addEventListener('click', () => show((target ?? first) - 1));
  next.addEventListener('click', () => show((target ?? first) + 1));
  planList.addEventListener('wheel', () => { target = undefined; }, { passive: true });
  planList.addEventListener('scroll', sync);
  new ResizeObserver(measure).observe(planList);
  measure();
}
setupPlanScroller();

const sceneGrid = byId('scene-grid');
const sceneTemplate = byId('scene-template');
content.scenes.cards.forEach((scene) => {
  const frame = sceneTemplate.content.cloneNode(true);
  const image = frame.querySelector('img');
  image.loading = 'lazy';
  image.dataset.later = `assets/art/${encodeURIComponent(scene.file)}`;
  image.alt = scene.alt;
  frame.querySelector('h3').textContent = scene.title;
  frame.querySelector('p').textContent = scene.note;
  if (scene.inkHeart) {
    frame.querySelector('.scene-image').append(byId('scene-heart-template').content.cloneNode(true));
  }
  if (scene.extraImage) {
    const detail = document.createElement('img');
    detail.className = 'scene-detail';
    detail.loading = 'lazy';
    detail.dataset.later = `assets/art/${encodeURIComponent(scene.extraImage.file)}`;
    detail.alt = scene.extraImage.alt;
    detail.decoding = 'async';
    frame.querySelector('.scene-image').append(detail);
  }
  sceneGrid.append(frame);
});

function prepareCardImages() {
  function reveal(image) {
    // Restore the <picture> preference before setting the fallback. This also
    // avoids fetching the animation for visitors who prefer reduced motion.
    const source = image.parentElement.querySelector('source[data-still]');
    if (source) source.srcset = source.dataset.still;
    if(source && image.dataset.later.endsWith('tsaritsa-loop.webp')) {
      const animation=document.createElement('source');
      animation.type='image/avif';
      animation.srcset=image.dataset.later.replace(/\.webp$/,'.avif');
      source.after(animation);
    }
    image.src = image.dataset.later;
    image.removeAttribute('data-later');
    if (image.parentElement.classList.contains('plan-art')) {
      image.parentElement.style.setProperty('--plan-poster', 'url("' + image.src + '")');
    }
  }

  function onceNear(elements, action, options) {
    if (!('IntersectionObserver' in window)) {
      elements.forEach(action);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      for (const {target, isIntersecting} of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        action(target);
      }
    }, options);
    elements.forEach(element => observer.observe(element));
  }

  // Native lazy loading alone can fetch several screens ahead. Wait for the
  // section, then prefetch one extra group of posters along the scroll axis.
  onceNear(document.querySelectorAll('.pin-sticker:not(.pin-tree)'), pin => pin.classList.add('visible-pin'), {rootMargin:'160px'});
  onceNear([planList], list => {
    list.classList.add('load-art');
    onceNear(list.querySelectorAll('img[data-later]'), reveal,
      {root: list, rootMargin: '0px 75%'});
  }, {rootMargin: '36px 0px'});
  onceNear(document.querySelectorAll('img[data-later]:not(.plan-art > img)'), reveal,
    {rootMargin: '420px 0px'});

  if ('IntersectionObserver' in window) {
    const lights = new IntersectionObserver(entries => {
      for (const {target, isIntersecting} of entries) {
        target.classList.toggle('is-offscreen', !isIntersecting);
      }
    }, {rootMargin: '90px 0px'});
    document.querySelectorAll('.garland, .paw-window').forEach(item => lights.observe(item));
  }
}
prepareCardImages();

if (!reducedMotion.matches && 'IntersectionObserver' in window) {
  const inkObserver = new IntersectionObserver((entries, observer) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      target.classList.remove('waiting-for-ink');
      observer.unobserve(target);
    }
  }, { rootMargin: '0px 0px -12% 0px' });
  document.querySelectorAll('.scene-heart').forEach(heart => {
    heart.classList.add('waiting-for-ink');
    inkObserver.observe(heart);
  });
}
const pawWindow = byId('paw-window');
const pawTarget = byId('paw-target');
const guestPaw = byId('guest-paw');
const pawInstruction = byId('paw-instruction');
const pawNote = byId('paw-note');
const pawContact = 'translate(3px, 6px) rotate(-9deg)';
let pawBusy = false;
let pawDrag;
let pawSparkTimer;

function centerOf(element) {
  const bounds = element.getBoundingClientRect();
  return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
}

async function slidePaw(transform, duration) {
  if (!reducedMotion.matches) {
    const start = getComputedStyle(guestPaw).transform;
    await guestPaw.animate([{ transform: start }, { transform }], {
      duration, easing: 'cubic-bezier(.22,.75,.33,1)',
    }).finished;
  }
  guestPaw.style.transform = transform;
}

async function returnPaw() {
  const home = getComputedStyle(guestPaw).getPropertyValue('--paw-home').trim();
  await slidePaw(home, 260);
  guestPaw.style.removeProperty('transform');
}

async function greetPaw() {
  if (pawBusy || pawDrag) return;
  pawBusy = true;
  clearTimeout(pawSparkTimer);
  pawWindow.classList.remove('is-contact');
  try {
    await slidePaw(pawContact, 320);
    pawWindow.classList.add('is-contact', 'is-warm');
    pawInstruction.hidden = true;
    pawNote.hidden = false;
    pawSparkTimer = setTimeout(() => pawWindow.classList.remove('is-contact'), 1150);
    if (!reducedMotion.matches) await new Promise((resolve) => setTimeout(resolve, 350));
    await returnPaw();
  } finally {
    pawBusy = false;
  }
}

pawTarget.addEventListener('click', greetPaw);
guestPaw.addEventListener('pointerdown', (event) => {
  if (pawBusy || pawDrag || event.button !== 0) return;
  event.preventDefault();
  const paw = centerOf(guestPaw);
  pawDrag = {
    id: event.pointerId, x: event.clientX - paw.x, y: event.clientY - paw.y,
    startX: event.clientX, startY: event.clientY, moved: false,
  };
  guestPaw.setPointerCapture(event.pointerId);
  pawWindow.classList.add('is-dragging');
});

function moveMitten(event) {
  if (Math.hypot(event.clientX - pawDrag.startX, event.clientY - pawDrag.startY) > 7) pawDrag.moved = true;
  if (!pawDrag.moved) return;
  const target = centerOf(pawTarget);
  const x = event.clientX - pawDrag.x - target.x;
  const y = event.clientY - pawDrag.y - target.y;
  const radius = pawTarget.offsetWidth / 2 + guestPaw.offsetWidth * .19;
  guestPaw.style.transform = `translate(${x}px, ${y}px) rotate(-13deg)`;
  pawWindow.classList.toggle('is-near', Math.hypot(x, y) <= radius);
}
guestPaw.addEventListener('pointermove', (event) => {
  if (pawDrag?.id === event.pointerId) moveMitten(event);
});

async function finishDrag(event) {
  if (pawDrag?.id !== event.pointerId) return;
  if (event.type === 'pointerup') moveMitten(event);
  const contact = event.type === 'pointerup' && (!pawDrag.moved || pawWindow.classList.contains('is-near'));
  pawDrag = undefined;
  pawWindow.classList.remove('is-dragging', 'is-near');
  if (contact) {
    await greetPaw();
  } else {
    pawBusy = true;
    try {
      await returnPaw();
    } finally {
      pawBusy = false;
    }
  }
}
guestPaw.addEventListener('pointerup', finishDrag);
guestPaw.addEventListener('pointercancel', finishDrag);
guestPaw.addEventListener('lostpointercapture', finishDrag);

const snow = byId('snow');
const flakePositions = [3, 53, 26, 88, 64, 11, 76, 37, 17, 96, 46, 30, 68, 7, 83, 39, 58, 91, 28, 71, 1, 48, 33, 79, 95, 21, 61, 44, 72, 13, 56, 98, 35, 85, 52, 24, 66, 9, 81, 41];
flakePositions.forEach((position, index) => {
  const flake = document.createElement('span');
  const duration = 12 + (index * 7) % 10;
  const phase = ((index * 17) % flakePositions.length) / flakePositions.length;
  flake.className = 'flake';
  flake.style.setProperty('--x', `${position}%`);
  flake.style.setProperty('--size', `${1.5 + ((index * 7) % 13) / 6}px`);
  flake.style.setProperty('--fall', `${duration}s`);
  flake.style.setProperty('--delay', `-${duration * phase}s`);
  flake.style.setProperty('--drift', `${(index * 17) % 43 - 20}px`);
  snow.append(flake);
});

snow.hidden = reducedMotion.matches;
reducedMotion.addEventListener('change', ({ matches }) => {
  snow.hidden = matches;
});

// Heights are fractions of the available space. The cord and lamps share the same curve.
const garlandCurves = {
  cover: [{ end: .57, sag: .50, star: true }, { end: 1, sag: .32, star: true }],
  corner: [{ end: 1, sag: .13, drop: .39, star: true }],
  divider: [{ end: .29, sag: .25 }, { end: .71, sag: .40, star: true }, { end: 1, sag: .25 }],
  album: [{ end: 1, sag: .32, drop: .32, star: true }],
  reward: [{ end: 1, sag: .36 }],
};
const rewardGarland = document.querySelector('.garland-reward');

function lightRewardGarland() {
  rewardGarland.querySelectorAll('.garland-lamp').forEach((lamp, index) => {
    lamp.classList.toggle('is-lit', index <= rewardLevel);
  });
}

function drawGarland(garland, width, height) {
  if (!width || !height) return;
  const style = getComputedStyle(garland);
  const shape = style.getPropertyValue('--drape').trim();
  const spacing = parseFloat(style.getPropertyValue('--lamp-spacing'));
  const wire = document.createElement('canvas');
  const scale = Math.min(window.devicePixelRatio, 2);
  wire.width = Math.round(width * scale);
  wire.height = Math.round(height * scale);
  const pen = wire.getContext('2d');
  if (!pen) return;
  pen.scale(scale, scale);
  const pieces = document.createDocumentFragment();
  pieces.append(wire);
  const top = shape === 'divider' ? height * .15 : 0;
  const curves = garlandCurves[shape];
  let left = 0;
  let order = 0;
  pen.moveTo(left, top);

  for (const { end, sag, drop = 0, star } of curves) {
    const span = width * end - left;
    const pairs = Math.max(1, Math.floor(span / (2 * spacing)));
    const count = shape === 'reward' ? content.quiz.surprise.tiers.length : 2 * pairs + 1;
    const depth = sag * height;
    const slope = drop * height;
    pen.quadraticCurveTo(left + span / 2, top + slope / 2 + depth * 2, left + span, top + slope);
    for (let i = 0; i < count; i++) {
      const t = (i + .5) / count;
      const x = left + t * span;
      const y = top + slope * t + 4 * depth * t * (1 - t);
      const pendant = star && i === (count - 1) / 2;
      const lead = pendant ? Math.min(13, height * .1) : 1 + (order * 3 % 5);
      pen.moveTo(x, y);
      pen.lineTo(x, y + lead);
      const lamp = document.createElement('span');
      lamp.className = pendant ? 'garland-lamp garland-star' : 'garland-lamp';
      if (shape === 'reward') lamp.dataset.rarity = content.quiz.surprise.tiers[i].id;
      lamp.style.left = x + 'px';
      lamp.style.top = (y + lead) + 'px';
      lamp.style.setProperty('--tilt', (pendant ? 0 : 12 * Math.sin(order * 4.2)) + 'deg');
      lamp.style.setProperty('--order', order);
      pieces.append(lamp);
      order++;
    }
    left += span;
    pen.moveTo(left, top + slope);
  }

  pen.lineWidth = 1.9;
  pen.strokeStyle = '#1c111cc4';
  pen.stroke();
  pen.lineWidth = .85;
  pen.strokeStyle = '#c3a373bf';
  pen.stroke();
  if (shape === 'divider') {
    for (const anchor of [0, ...curves.map(curve => curve.end)]) {
      const x = Math.min(width - 3, Math.max(3, anchor * width));
      pen.beginPath();
      pen.arc(x, top, 2.7, 0, Math.PI * 2);
      pen.fillStyle = '#95623e';
      pen.fill();
      pen.stroke();
      pen.fillStyle = '#ffedc1';
      pen.fillRect(x - 1.3, top - 1.4, 1.6, 1.4);
    }
  }
  garland.replaceChildren(pieces);
  if (garland === rewardGarland) lightRewardGarland();
}

const garlandObserver = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) drawGarland(target, contentRect.width, contentRect.height);
});
document.querySelectorAll('.garland').forEach((garland) => garlandObserver.observe(garland));

const albumDialog = byId('album-dialog');
const albumOpen = byId('album-open');
const albumSpread = byId('album-spread');
const albumTitle = byId('album-page-title');
const albumPhotos = byId('album-photos');
const albumCaption = byId('album-caption');
const albumNote = byId('album-margin-text');
const albumSong = byId('album-song');
const albumSongCover = albumSong.querySelector('.music-cover');
const albumPageNumber = byId('album-page-number');
const albumPrevious = byId('album-prev');
const albumNext = byId('album-next');
const albumPhotoTemplate = byId('album-photo-template');
const albumSpreads = Array.isArray(content.album?.spreads) ? content.album.spreads : [];
let albumIndex = 0;
let albumSongIndex = -1;
let albumTurnAnimation;

albumOpen.disabled = !albumSpreads.length;

function clearAlbumPhotos() {
  albumPhotos.querySelectorAll('img').forEach((image) => gift.forget(image));
  albumPhotos.replaceChildren();
}

function makeAlbumPrint(photo) {
  const print = albumPhotoTemplate.content.cloneNode(true);
  const frame = print.querySelector('.album-print-image');
  const missing = print.querySelector('.album-photo-missing');
  const label = print.querySelector('figcaption');
  label.textContent = photo.label || '';
  label.hidden = !photo.label && !photo.note;
  if (photo.note) {
    const note = document.createElement('span');
    note.className = 'album-photo-note';
    note.textContent = photo.note;
    label.append(note);
  }

  if (typeof photo.file !== 'string' || !/^protected\/[a-f0-9]{16}\.webp$/.test(photo.file)) {
    missing.hidden = false;
    return print;
  }

  const image = document.createElement('img');
  image.alt = photo.alt || 'Фотография из альбома';
  image.decoding = 'async';
  if (Number.isInteger(photo.width) && Number.isInteger(photo.height) && photo.width > 0 && photo.height > 0) {
    image.width = photo.width;
    image.height = photo.height;
    if (photo.turnLeft) {
      frame.classList.add('turn-left');
      frame.style.aspectRatio = `${photo.height} / ${photo.width}`;
      image.style.width = `${100 * photo.width / photo.height}%`;
    }
  }
  image.hidden = true;
  image.addEventListener('load', () => {
    image.hidden = false;
  }, { once: true });
  image.addEventListener('error', () => {
    image.remove();
    missing.hidden = false;
  }, { once: true });
  frame.append(image);
  gift.image(image,photo.file);
  return print;
}

function showAlbumSpread() {
  const spread = albumSpreads[albumIndex];
  const focused = document.activeElement;
  clearAlbumPhotos();
  albumSpread.dataset.layout = spread.layout || 'duo';
  albumTitle.textContent = spread.title;
  albumCaption.textContent = spread.caption || '';
  albumCaption.hidden = !spread.caption;
  albumNote.textContent = spread.marginNote || '';
  albumNote.parentElement.hidden = !spread.marginNote;
  (spread.photos || []).forEach((photo) => albumPhotos.append(makeAlbumPrint(photo)));
  setAlbumSong(spread.song);
  albumPageNumber.textContent = `${albumIndex + 1} из ${albumSpreads.length}`;
  albumPrevious.disabled = albumIndex === 0;
  albumNext.disabled = albumIndex === albumSpreads.length - 1;
  if (focused === albumPrevious && albumPrevious.disabled) albumNext.focus({ preventScroll: true });
  if (focused === albumNext && albumNext.disabled) albumPrevious.focus({ preventScroll: true });
  if (focused === albumSong && albumSong.hidden) {
    (albumNext.disabled ? albumPrevious : albumNext).focus({ preventScroll: true });
  }
  albumSpread.scrollTop = 0;
  albumDialog.scrollTop = 0;
}

function turnAlbumPage(offset) {
  const next = albumIndex + offset;
  if (!albumDialog.open || next < 0 || next >= albumSpreads.length) return;
  albumIndex = next;
  showAlbumSpread();
  albumTurnAnimation?.cancel();
  if (!reducedMotion.matches) {
    albumTurnAnimation = albumPhotos.animate([
      { opacity: 0.45, transform: `translateX(${offset * 12}px)` },
      { opacity: 1, transform: 'translateX(0)' },
    ], { duration: 230, easing: 'ease-out' });
  }
}

albumOpen.addEventListener('click', () => {
  if (!albumSpreads.length || albumDialog.open) return;
  albumIndex = 0;
  albumDialog.showModal();
  showAlbumSpread();
});
albumPrevious.addEventListener('click', () => turnAlbumPage(-1));
albumNext.addEventListener('click', () => turnAlbumPage(1));
albumDialog.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  turnAlbumPage(event.key === 'ArrowLeft' ? -1 : 1);
});
albumDialog.addEventListener('close', () => {
  if (albumDialog.open) return;
  albumTurnAnimation?.cancel();
  clearAlbumPhotos();
  setAlbumSong(null);
  albumOpen.focus({ preventScroll: true });
});

function setupEarphones(onConnect) {
  const section = byId('video');
  const board = byId('earphones');
  const cable = byId('ear-cable');
  const heart = byId('wire-heart');
  const split = byId('ear-split');
  const plug = section.querySelector('.ear-plug');
  const wires = section.querySelector('.ear-wires');
  const buds = [...board.querySelectorAll('.ear-bud')];
  const leads = buds.map(bud => bud.querySelector('i'));
  const words = content.cinema.headphones;
  let drag, animationFrame;

  // The wire follows the ends of the two stems, including during the snap animation.
  function drawCable() {
    const origin = wires.getBoundingClientRect();
    const area = board.getBoundingClientRect();
    const jack = plug.getBoundingClientRect();
    const x = area.left - origin.left + area.width / 2;
    const y = area.top - origin.top + area.height * .7;
    const r = Math.min(area.height * .2, area.width * .115);
    const bottom = y + r * 1.45;
    const loop = `M${x} ${y}
      c${r * .34} ${-r * .96} ${r * 1.64} ${-r * .38} ${r * .78} ${r * .74}
      Q${x + r * .53} ${y + r * 1.06} ${x} ${bottom}
      Q${x - r * .53} ${y + r * 1.06} ${x - r * .78} ${y + r * .74}
      C${x - r * 1.64} ${y - r * .38} ${x - r * .34} ${y - r * .96} ${x} ${y}Z`;
    const branches = leads.map((tip, i) => {
      const rect = tip.getBoundingClientRect();
      const sx = rect.left - origin.left, sy = rect.top - origin.top;
      const side = i ? 1 : -1;
      const bend = Math.max(12, (y - sy) * .66);
      return `M${sx} ${sy} C${sx - side * bend * .38} ${sy + bend}
        ${x + side * r * .18} ${y - bend} ${x} ${y}`;
    });
    const px = jack.left - origin.left, py = jack.top - origin.top;
    const endX = px + jack.width / 2;
    const tail = jack.width > jack.height
      ? `C${x + r} ${bottom + r * .5} ${px - r} ${py + jack.height / 2} ${px + 2} ${py + jack.height / 2}`
      : jack.top < area.bottom + 35 && jack.left < area.right
        ? `C${x + r * .42} ${bottom + r * .6} ${endX} ${py - 21} ${endX} ${py + 2}`
        : `C${x + r * 1.75} ${bottom + r * .75} ${endX} ${py + jack.height + 85} ${endX} ${py + jack.height - 2}`;
    cable.setAttribute('d', branches.join(' ') + loop + `M${x} ${bottom} ` + tail);
    heart.setAttribute('d', loop);
    split.setAttribute('transform', `translate(${x} ${y - r * .22}) scale(${Math.min(1, r / 54)})`);
  }

  function followMotion() {
    drawCable();
    if (buds.some(bud => bud.getAnimations().length)) animationFrame = requestAnimationFrame(followMotion);
  }

  const observer = new ResizeObserver(drawCable);
  for (const part of [wires, board, plug, section.querySelector('.cinema-set')]) observer.observe(part);

  for (const bud of buds) {
    const side = bud.dataset.ear;
    const dock = board.querySelector(`.ear-dock[data-ear="${side}"]`);
    let moved = false;

    function settle(connected) {
      const from = bud.getBoundingClientRect();
      dock.classList.remove('is-near');
      bud.classList.remove('is-dragging');
      bud.style.translate = '';
      bud.disabled = dock.disabled = connected;
      const to = bud.getBoundingClientRect();
      if (!reducedMotion.matches) {
        bud.animate([{ translate: `${from.left - to.left}px ${from.top - to.top}px` }, { translate: '0 0' }],
          { duration: 290, easing: 'cubic-bezier(.2,.8,.35,1)' });
      }
      cancelAnimationFrame(animationFrame);
      followMotion();
      if (!connected) return;
      const remaining = buds.find(button => !button.disabled);
      if (remaining) gift.warmVideo();
      const message = remaining ? words[side + 'Only'] : words.connected;
      byId('ear-status').textContent = message;
      byId('pocket-standby').querySelector('strong').textContent = message;
      if (!remaining) {
        section.classList.add('is-connected');
        onConnect();
      }
    }

    function activate(event) {
      if (drag || bud.disabled || (event.currentTarget === bud && event.detail && moved)) return;
      settle(true);
      if (!event.detail) (buds.find(button => !button.disabled) || byId('pocket-play')).focus({ preventScroll: true });
    }

    function overDock(event) {
      const rect = dock.getBoundingClientRect();
      const inside = (x, y) => x >= rect.left - 9 && x <= rect.right + 9 && y >= rect.top - 12 && y <= rect.bottom + 8;
      // Test the unbounded drop point even when the wire limits the visual travel.
      return inside(event.clientX, event.clientY) || inside(event.clientX + drag.offsetX, event.clientY + drag.offsetY);
    }

    bud.addEventListener('pointerdown', event => {
      if (drag || !event.isPrimary || event.button !== 0 || bud.disabled) return;
      for (const animation of bud.getAnimations()) animation.cancel();
      moved = false;
      const head = bud.getBoundingClientRect();
      drag = {
        bud, id: event.pointerId, x: event.clientX, y: event.clientY,
        offsetX: head.left + head.width / 2 - event.clientX,
        offsetY: head.top + head.height * .266 - event.clientY,
      };
      bud.setPointerCapture(event.pointerId);
    });
    bud.addEventListener('pointermove', event => {
      if (drag?.bud !== bud || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      bud.classList.add('is-dragging');
      const limit = board.clientWidth * .32;
      const top = -dock.clientWidth * .4;
      bud.style.translate = `${Math.max(-limit, Math.min(limit, dx))}px ${Math.max(top, Math.min(board.clientHeight * .5, dy))}px`;
      dock.classList.toggle('is-near', overDock(event));
      drawCable();
    });
    function finish(event) {
      if (drag?.bud !== bud || drag.id !== event.pointerId) return;
      const accepted = moved && event.type === 'pointerup' && overDock(event);
      drag = null;
      if (moved) settle(accepted);
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) bud.addEventListener(type, finish);
    bud.addEventListener('click', activate);
    dock.addEventListener('click', activate);
  }
}

// Video and playlist share the volume setting and pause each other without seeking.
const pocketVideo = byId('pocket-video');

function setupPocketPlayer(clips, video) {
  const player = byId('pocket');
  const lcd = byId('pocket-lcd');
  const title = byId('pocket-title');
  const memory = byId('pocket-memory');
  const memoryDate = byId('memory-date');
  const memoryCaption = byId('memory-caption');
  const announcement = byId('pocket-announcement');
  const position = byId('pocket-position');
  const progress = byId('pocket-progress');
  const count = byId('pocket-count');
  const favorites = new Set();
  const volumeControl = byId('music-volume');
  const elapsed = byId('pocket-elapsed');
  const length = byId('pocket-length');
  const error = byId('pocket-error');
  const play = byId('pocket-play');
  const back = byId('pocket-back');
  const forward = byId('pocket-forward');
  const heart = byId('pocket-heart');
  const home = byId('pocket-home');
  const options = byId('pocket-options');
  const menu = byId('pocket-menu');
  const items = byId('pocket-items');
  const actions = [];
  const speeds = [0.5, 0.75, 1, 1.25, 1.5];
  let clip = clips[0];
  let menuButton;
  let selected = 0;
  let frame;

  function clock(seconds) {
    const whole = Math.floor(seconds);
    return String(Math.floor(whole / 60)).padStart(2, '0') + ':' + String(whole % 60).padStart(2, '0');
  }

  function setVideoVolume() {
    video.volume = Number(volumeControl.value) / 100 * (clip.gain ?? 1);
  }

  function describe(button, text) {
    button.setAttribute('aria-label', text);
    button.title = text;
  }

  function updateKeys() {
    const action = video.paused ? 'Воспроизвести видео' : 'Поставить видео на паузу';
    player.classList.toggle('is-playing', !video.paused);
    player.classList.toggle('in-menu', !menu.hidden);
    describe(play, menu.hidden ? action : 'Выбрать пункт');
    const liked = favorites.has(menuButton === home ? clips[selected] : clip);
    player.classList.toggle('is-favorite', liked);
    describe(heart, liked ? 'Снять отметку с видео' : 'Отметить видео');
    heart.setAttribute('aria-pressed', String(liked));
    describe(back, menu.hidden ? 'Предыдущее видео. Удерживай для перемотки назад' : 'Предыдущий пункт');
    describe(forward, menu.hidden ? 'Следующее видео. Удерживай для перемотки вперёд' : 'Следующий пункт');
    home.setAttribute('aria-expanded', String(menuButton === home));
    options.setAttribute('aria-expanded', String(menuButton === options));
    player.querySelector('.pocket-repeat').hidden = !video.loop;
  }

  function updateTime() {
    const time = video.currentTime;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const timestamp = clock(video.ended ? Math.round(duration) : time);
    if (elapsed.textContent !== timestamp) elapsed.textContent = timestamp;
    const played = duration ? time / duration : 0;
    progress.style.setProperty('--played', played * 100 + '%');
  }

  let lastPaint = 0;
  function drawTime(now = performance.now()) {
    if (now - lastPaint > 65) { updateTime(); lastPaint = now; }
    if (!video.paused) frame = requestAnimationFrame(drawTime);
  }

  function updateMemory() {
    const note = clip.flashback;
    const finished = !!note && video.ended;
    player.classList.toggle('is-memory-end', finished);
    if (note) {
      memoryCaption.textContent = finished ? note.ending : note.caption;
      if (finished) announcement.textContent = note.ending;
    }
  }

  function loadClip(next) {
    cancelHold();
    gift.pause(video);
    clip = next;
    memory.hidden = !clip.flashback;
    player.classList.toggle('is-flashback', !!clip.flashback);
    if (clip.flashback) memoryDate.textContent = clip.flashback.date;
    title.textContent = clip.title;
    video.style.objectPosition = (clip.focusX || '50%') + ' 50%';
    setVideoVolume();
    count.textContent = (clips.indexOf(clip) + 1) + '/' + clips.length;
    const label = clip.flashback ? [clip.title, clip.subtitle, clip.flashback.date].join(', ') : clip.title;
    announcement.textContent = label;
    video.setAttribute('aria-label', label);
    video.defaultPlaybackRate = video.playbackRate;
    gift.poster(video,clip.poster);
    gift.select(video, clip.file);
    updateMemory();
    error.hidden = true;
    length.textContent = clock(Math.round(clip.duration));
    updateTime();
    updateKeys();
  }

  function showError(text) {
    error.textContent = text;
    error.hidden = false;
  }

  function showControls() {
    const header = document.querySelector('.site-header').getBoundingClientRect().bottom;
    const bounds = player.getBoundingClientRect();
    const room = innerHeight - header - bounds.height;
    const margin = Math.min(16, Math.max(0, room / 2));
    const top = room < 0 || bounds.top < header
      ? bounds.top - header - margin
      : Math.max(0, bounds.bottom - innerHeight + margin);
    if (Math.abs(top) > 1) window.scrollBy({ top, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  }

  async function start(time) {
    if (player.inert) return;
    showControls();
    if (video.error && video.src) video.load();
    error.hidden = true;
    if (time !== undefined && video.src) video.currentTime = time;
    try {
      pauseMusic();
      await gift.play(video, clip.file);
    } catch (e) {
      if (e.name !== 'AbortError') showError('Не удалось запустить видео. Нажми ещё раз.');
    }
  }

  function toggle() {
    cancelHold();
    if (!menu.hidden) actions[selected]();
    else if (video.paused) start();
    else gift.pause(video);
  }

  function closeMenu() {
    cancelHold();
    if (menu.hidden) return;
    menu.hidden = true;
    menuButton = undefined;
    updateKeys();
    announcement.textContent = clip.title;
  }

  function selectItem(index) {
    const rows = [...items.children];
    selected = (index + rows.length) % rows.length;
    rows.forEach((row, i) => row.classList.toggle('is-selected', i === selected));
    const current = rows[selected];
    position.textContent = (selected + 1) + '/' + rows.length;
    announcement.textContent = current.innerText;
    updateKeys();
    revealSelection();
  }

  function revealSelection() {
    if (menu.hidden) return;
    const current = items.children[selected];
    if (!current) return;
    if (current.offsetTop < items.scrollTop) items.scrollTop = current.offsetTop;
    if (current.offsetTop + current.offsetHeight > items.scrollTop + items.clientHeight) {
      items.scrollTop = current.offsetTop + current.offsetHeight - items.clientHeight;
    }
  }

  // A phone rotation can change how many complete rows fit on the display.
  new ResizeObserver(revealSelection).observe(items);

  function addItem(label, detail, action, film) {
    const row = document.createElement('div');
    const value = document.createElement('span');
    row.setAttribute('role', 'listitem');
    if (film) {
      const thumbnail = new Image();
      thumbnail.alt = '';
      gift.thumbnail(thumbnail,film.poster);
      const filename = document.createElement('strong');
      filename.textContent = label;
      const subtitle = document.createElement('small');
      subtitle.textContent = film.subtitle;
      row.className = 'pocket-file';
      row.classList.toggle('is-flashback', !!film.flashback);
      row.classList.toggle('is-liked', favorites.has(film));
      if (film === clip) row.setAttribute('aria-current', 'true');
      row.append(thumbnail, filename, subtitle);
    } else {
      row.textContent = label;
    }
    value.textContent = detail;
    row.append(value);
    actions.push(() => action(value));
    items.append(row);
  }

  function openMenu(button) {
    cancelHold();
    if (menuButton === button) return closeMenu();
    showControls();
    gift.pause(video);
    menuButton = button;
    items.replaceChildren();
    actions.length = 0;
    let index = 0;
    const heading = byId('pocket-menu-title');
    menu.classList.toggle('shows-files', button === home);
    if (button === home) {
      heading.textContent = 'Видео';
      index = clips.indexOf(clip);
      clips.forEach(film => {
        addItem(film.title, clock(Math.round(film.duration)), () => {
          closeMenu();
          if (film !== clip) loadClip(film);
          start();
        }, film);
      });
    } else {
      heading.textContent = 'Настройки';
      const rateText = () => String(video.playbackRate).replace('.', ',') + '×';
      const loopText = () => video.loop ? 'Вкл.' : 'Выкл.';
      addItem('Скорость', rateText(), value => {
        video.playbackRate = speeds[(speeds.indexOf(video.playbackRate) + 1) % speeds.length];
        announcement.textContent = value.textContent = rateText();
      });
      addItem('Повтор', loopText(), value => {
        video.loop = !video.loop;
        announcement.textContent = value.textContent = loopText();
        updateKeys();
      });
      addItem('Смотреть сначала', '↺', () => { closeMenu(); start(0); });
    }
    menu.hidden = false;
    selectItem(index);
  }

  function step(direction) {
    if (!menu.hidden) return selectItem(selected + direction);
    loadClip(clips[(clips.indexOf(clip) + direction + clips.length) % clips.length]);
    start();
  }

  // A tap changes files. Hold either transport key to scan through the same file.
  let hold;
  function cancelHold() {
    if (!hold) return;
    clearTimeout(hold.delay);
    clearInterval(hold.timer);
    hold = undefined;
  }

  function beginHold(source, direction) {
    cancelHold();
    hold = { source, direction };
    if (!menu.hidden || !Number.isFinite(video.duration)) return;

    function scan() {
      if (!Number.isFinite(video.duration) || !menu.hidden) return cancelHold();
      const end = Math.max(0, video.duration - .05);
      video.currentTime = Math.max(0, Math.min(end, video.currentTime + direction * .32));
      updateTime();
    }
    hold.delay = setTimeout(() => {
      hold.resume = !video.paused;
      gift.pause(video);
      hold.timer = setInterval(scan, 80);
      scan();
    }, 380);
  }

  function release(source) {
    if (hold?.source !== source) return;
    const { direction, timer, resume } = hold;
    cancelHold();
    if (!timer) step(direction);
    else if (resume && !document.hidden && music.paused) start();
  }

  function bindTransport(button, direction) {
    button.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      beginHold(event.pointerId, direction);
    });
    button.addEventListener('pointerup', event => release(event.pointerId));
    button.addEventListener('lostpointercapture', event => {
      if (hold?.source === event.pointerId) cancelHold();
    });
    button.addEventListener('contextmenu', event => event.preventDefault());
    // Assistive technology can activate a button without a pointer sequence.
    button.addEventListener('click', event => {
      if (!event.detail) step(direction);
    });
  }

  video.addEventListener('loadedmetadata', () => {
    clip.duration = video.duration;
    length.textContent = clock(Math.round(video.duration));
    updateTime();
  });
  video.addEventListener('play', () => {
    if (player.inert) return gift.pause(video);
    if (video.paused) return;
    if (!music.paused) pauseMusic();
    updateKeys();
    cancelAnimationFrame(frame);
    drawTime();
  });
  video.addEventListener('pause', () => {
    cancelAnimationFrame(frame);
    updateKeys();
    updateTime();
  });
  video.addEventListener('ended', updateTime);
  video.addEventListener('ended', updateMemory);
  video.addEventListener('play', updateMemory);
  video.addEventListener('seeking', updateMemory);
  video.addEventListener('seeked', updateTime);
  video.addEventListener('error', () => showError('Не получилось загрузить видео. Нажми ещё раз.'));
  volumeControl.addEventListener('input', setVideoVolume);
  play.addEventListener('click', toggle);
  bindTransport(back, -1);
  bindTransport(forward, 1);
  heart.addEventListener('click', () => {
    const film = menuButton === home ? clips[selected] : clip;
    if (favorites.has(film)) favorites.delete(film);
    else favorites.add(film);
    if (menuButton === home) items.children[selected].classList.toggle('is-liked', favorites.has(film));
    updateKeys();
  });
  home.addEventListener('click', () => openMenu(home));
  options.addEventListener('click', () => openMenu(options));
  player.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const activate = event.key === ' ' || event.key === 'Enter';
    const left = event.key === 'ArrowLeft' || (activate && event.target === back);
    const right = event.key === 'ArrowRight' || (activate && event.target === forward);
    if (left || right) {
      if (!event.repeat) beginHold(event.key, left ? -1 : 1);
    } else if (event.key === 'Escape' && !menu.hidden) closeMenu();
    else if (!menu.hidden && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      step(event.key === 'ArrowUp' ? -1 : 1);
    } else return;
    event.preventDefault();
  });
  player.addEventListener('keyup', event => release(event.key));
  player.addEventListener('focusout', () => {
    if (typeof hold?.source === 'string') cancelHold();
  });
  window.addEventListener('blur', cancelHold);
  function suspend() {
    cancelHold();
    gift.pause(video);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) suspend();
    }).observe(lcd);
  }
  video.loop = false;
  setupEarphones(() => {
    player.inert = false;
    byId('pocket-standby').hidden = true;
    loadClip(clip);
    start();
  });
}

setupPocketPlayer(content.cinema.clips, pocketVideo);

const quizSection = byId('quiz');
const quizForm = byId('quiz-form');
const quizFieldset = byId('quiz-fieldset');
const quizOptions = byId('quiz-options');
const quizQuestion = byId('quiz-question');
const quizIllustration = byId('quiz-illustration');
const quizIllustrationImage = byId('quiz-illustration-image');
const quizIllustrationMask = byId('quiz-illustration-mask');
const quizFeedback = byId('quiz-feedback');
const quizCheck = byId('quiz-check');
const quizNext = byId('quiz-next');
const quizResult = byId('quiz-result');
const questions = content.quiz.questions;
const surprise = content.quiz.surprise;
const rewardTitle = byId('reward-title');
const rewardPlay = byId('reward-play');
const rewardRarity = byId('reward-rarity');
const rewardStar = byId('reward-star');
const rewardStarImage = byId('reward-star-image');
const rewardInstruction = byId('reward-instruction');
const rewardPickup = byId('reward-pickup');
const rewardPickupTitle = byId('reward-pickup-title');
const pickupAddress = byId('reward-pickup-address');
const rewardHoldDuration = 620;
const rewardTurnDuration = 540;
const rewardRevealDuration = 620;
const rewardChimePitches = [293.66, 369.99, 440, 493.88, 587.33];
const rewardBellPartials = [
  { ratio: 1, level: 0.64, decay: 0.58 },
  { ratio: 2.01, level: 0.25, decay: 0.33 },
  { ratio: 2.71, level: 0.11, decay: 0.15 },
];
let currentQuestion = 0;
let score = 0;
let rewardLevel = 0;
let rewardHeldInput = null;
let rewardHoldTimer = null;
let rewardTransitionTimer = null;
let rewardSound = null;

rewardStar.style.setProperty('--reward-hold-duration', `${rewardHoldDuration}ms`);
quizResult.style.setProperty('--reward-turn-duration', `${rewardTurnDuration}ms`);
quizResult.style.setProperty('--reward-reveal-duration', `${rewardRevealDuration}ms`);

function showRewardLevel() {
  const tier = surprise.tiers[rewardLevel];
  const atUltra = rewardLevel === surprise.tiers.length - 1;
  quizResult.dataset.rarity = tier.id;
  lightRewardGarland();
  rewardRarity.textContent = tier.name;
  rewardStarImage.src = tier.file;
  rewardInstruction.textContent = atUltra ? surprise.ultraInstruction : surprise.instruction;
  rewardStar.setAttribute('aria-label', atUltra ? 'Открытие награды' : 'Звезда сюрприза');
  const nextTier = surprise.tiers[rewardLevel + 1];
  if (nextTier) {
    const nextImage = new Image();
    nextImage.src = nextTier.file;
  }
}

function unlockRewardSound() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  try {
    rewardSound ??= new AudioContext();
    if (rewardSound.state !== 'running') rewardSound.resume().catch(() => {});
  } catch {
    // The reward remains usable in browsers where audio output is unavailable.
  }
}

function playRewardChime(isFinal = false) {
  if (rewardSound?.state !== 'running') return;
  const volume = music.paused ? 0.028 : 0.014 * Math.min(1, music.volume / 0.35);
  if (volume === 0) return;

  const notes = isFinal ? [
    { frequency: 293.66, delay: 0, level: 0.9 },
    { frequency: 369.99, delay: 0.17, level: 0.82 },
    { frequency: 440, delay: 0.36, level: 0.75 },
  ] : [{ frequency: rewardChimePitches[rewardLevel - 1], delay: 0, level: 1 }];
  const start = rewardSound.currentTime + 0.012;
  notes.forEach((note) => ringRewardBell(note.frequency, start + note.delay, volume * note.level));
}

function ringRewardBell(frequency, start, volume) {
  const attackEnd = start + 0.024;
  for (const { ratio, level, decay } of rewardBellPartials) {
    const peak = volume * level;
    const decayEnd = attackEnd + decay;
    const end = decayEnd + 0.02;
    const tone = rewardSound.createOscillator();
    const envelope = rewardSound.createGain();
    tone.frequency.value = frequency * ratio;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(peak, attackEnd);
    envelope.gain.exponentialRampToValueAtTime(peak * 0.006, decayEnd);
    envelope.gain.linearRampToValueAtTime(0, end);
    tone.connect(envelope).connect(rewardSound.destination);
    tone.start(start);
    tone.stop(end);
  }
}

function releaseRewardHold() {
  rewardHeldInput = null;
  window.clearTimeout(rewardHoldTimer);
  rewardHoldTimer = null;
  rewardStar.classList.remove('is-holding');
}

function setPickupVisible(visible) {
  quizSection.classList.toggle('has-pickup', visible);
  quizSection.setAttribute('aria-labelledby', visible ? rewardPickupTitle.id : 'quiz-title');
  rewardTitle.hidden = visible;
  rewardPlay.hidden = visible;
  rewardPickup.hidden = !visible;
  pickupAddress.textContent = visible ? surprise.pickupAddress.trim() : '';
  pickupAddress.parentElement.hidden = !pickupAddress.textContent;
}

function resetReward() {
  releaseRewardHold();
  window.clearTimeout(rewardTransitionTimer);
  rewardTransitionTimer = null;
  rewardLevel = 0;
  quizResult.classList.remove('is-upgrading', 'is-revealing');
  rewardStar.removeAttribute('aria-disabled');
  setPickupVisible(false);
}

function showRewardPickup() {
  rewardTransitionTimer = null;
  quizResult.classList.remove('is-revealing');
  setPickupVisible(true);
  rewardPickupTitle.focus({ preventScroll: true });

  const room = innerHeight - document.querySelector('.site-header').offsetHeight - 16;
  if (quizSection.offsetHeight <= room) {
    quizSection.scrollIntoView({ block: 'start' });
  } else {
    const focusArea = quizResult.offsetHeight <= room ? quizResult : rewardPickup;
    focusArea.scrollIntoView({ block: focusArea.offsetHeight <= room ? 'center' : 'start' });
  }
}

function advanceReward() {
  if (rewardLevel === surprise.tiers.length - 1) {
    rewardStar.setAttribute('aria-disabled', 'true');
    playRewardChime(true);
    if (reducedMotion.matches) {
      showRewardPickup();
    } else {
      quizResult.classList.add('is-revealing');
      rewardTransitionTimer = window.setTimeout(showRewardPickup, rewardRevealDuration);
    }
    return;
  }

  rewardLevel += 1;
  if (reducedMotion.matches) {
    showRewardLevel();
    playRewardChime();
    return;
  }

  quizResult.classList.add('is-upgrading');
  rewardTransitionTimer = window.setTimeout(() => {
    showRewardLevel();
    playRewardChime();
    rewardTransitionTimer = window.setTimeout(() => {
      quizResult.classList.remove('is-upgrading');
      rewardTransitionTimer = null;
    }, rewardTurnDuration / 2);
  }, rewardTurnDuration / 2);
}

function startRewardHold(input) {
  if (rewardHeldInput !== null || rewardTransitionTimer !== null || quizResult.hidden || rewardPlay.hidden) return false;

  rewardHeldInput = input;
  rewardStar.classList.add('is-holding');
  rewardHoldTimer = window.setTimeout(() => {
    rewardHoldTimer = null;
    rewardStar.classList.remove('is-holding');
    advanceReward();
  }, rewardHoldDuration);
  return true;
}

rewardStar.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  const { pointerId, clientX, clientY } = event;
  if (!startRewardHold({ pointerId, clientX, clientY })) return;
  // A synthesized mouse press on touch release can steal focus from the revealed reward.
  if (event.pointerType === 'touch') event.preventDefault();
  rewardStar.setPointerCapture(pointerId);
});
rewardStar.addEventListener('pointermove', (event) => {
  if (event.pointerId !== rewardHeldInput?.pointerId || rewardHoldTimer === null) return;
  const distance = Math.hypot(event.clientX - rewardHeldInput.clientX, event.clientY - rewardHeldInput.clientY);
  if (distance > 24) releaseRewardHold();
});
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((eventName) => {
  rewardStar.addEventListener(eventName, (event) => {
    if (event.pointerId === rewardHeldInput?.pointerId) releaseRewardHold();
  });
});
rewardStar.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  if (!event.repeat) startRewardHold(event.key);
});
rewardStar.addEventListener('keyup', (event) => {
  if (event.key === rewardHeldInput) releaseRewardHold();
});
rewardStar.addEventListener('blur', releaseRewardHold);
window.addEventListener('blur', releaseRewardHold);
rewardStar.addEventListener('contextmenu', (event) => event.preventDefault());

function showQuestion() {
  const question = questions[currentQuestion];
  const progress = byId('quiz-progress');
  progress.textContent = `Вопрос ${currentQuestion + 1} из ${questions.length}`;
  questions.forEach((_, index) => {
    const star = document.createElement('span');
    star.setAttribute('aria-hidden', 'true');
    star.classList.toggle('is-lit', index <= currentQuestion);
    progress.append(star);
  });
  quizQuestion.textContent = question.prompt;
  const illustration = question.illustration;
  quizFieldset.classList.toggle('has-meme', Boolean(illustration?.hideLastLine));
  quizFieldset.classList.toggle('has-lineup', Boolean(illustration && !illustration.hideLastLine));
  quizIllustrationMask.hidden = !illustration?.hideLastLine;
  quizIllustration.hidden = !illustration;
  if (illustration) {
    quizIllustrationImage.alt = illustration.alt;
    quizIllustrationImage.width = illustration.width;
    quizIllustrationImage.height = illustration.height;
    quizIllustrationImage.src = illustration.file;
  } else {
    quizIllustrationImage.removeAttribute('src');
  }
  quizOptions.replaceChildren();

  question.options.forEach((option, index) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'answer';
    input.value = index;
    input.required = true;
    const stub = document.createElement('span');
    stub.className = 'quiz-stub';
    stub.setAttribute('aria-hidden', 'true');
    stub.textContent = String.fromCharCode('А'.charCodeAt(0) + index);
    const text = document.createElement('span');
    text.textContent = option;
    label.append(input, stub, text);
    quizOptions.append(label);
  });

  quizFieldset.disabled = false;
  quizCheck.disabled = true;
  quizCheck.hidden = false;
  quizNext.hidden = true;
  quizFeedback.textContent = '';
}

quizOptions.addEventListener('change', () => { quizCheck.disabled = false; });

quizForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const answer = new FormData(quizForm).get('answer');
  if (quizFieldset.disabled || answer === null) return;

  const { correct, note, options } = questions[currentQuestion];
  const isCorrect = Number(answer) === correct;
  if (isCorrect) score += 1;
  else quizOptions.children[answer].classList.add('is-incorrect');
  quizOptions.children[correct].classList.add('is-correct');
  const feedback = isCorrect ? 'Верно!' : `Правильно было выбрать «${options[correct]}».`;
  quizFeedback.textContent = note ? `${feedback} ${note}` : feedback;
  quizIllustrationMask.hidden = true;
  quizFieldset.disabled = true;
  quizCheck.hidden = true;
  quizNext.hidden = false;
  quizNext.textContent = currentQuestion + 1 === questions.length ? 'Открыть сюрприз' : 'Дальше';
  quizNext.focus({ preventScroll: true });
  quizNext.scrollIntoView({ block: 'nearest', behavior: 'instant' });
});

quizNext.addEventListener('click', () => {
  currentQuestion += 1;
  if (currentQuestion < questions.length) {
    showQuestion();
    quizQuestion.focus({ preventScroll: true });
    const panel = quizForm.closest('.quiz-panel');
    const room = innerHeight - document.querySelector('.site-header').offsetHeight - 32;
    panel.scrollIntoView({ block: panel.offsetHeight > room ? 'start' : 'nearest', behavior: 'instant' });
    return;
  }

  quizForm.hidden = true;
  byId('quiz-score').textContent = `Правильных ответов ${score} из ${questions.length}`;
  unlockRewardSound();
  resetReward();
  showRewardLevel();
  quizResult.hidden = false;
  rewardTitle.focus();
});

byId('quiz-restart').addEventListener('click', () => {
  currentQuestion = 0;
  score = 0;
  quizResult.hidden = true;
  resetReward();
  quizForm.hidden = false;
  showQuestion();
  quizQuestion.focus();
});
showQuestion();

const musicPlayer = document.querySelector('.music-player');
const musicToggle = byId('music-toggle');
const musicPrevious = byId('music-previous');
const musicNext = byId('music-next');
const musicCurrent = byId('music-current');
const musicArtist = byId('music-artist');
const musicCover = byId('music-cover');
const musicOptionsToggle = byId('music-options-toggle');
const musicOptions = byId('music-options');
const musicList = byId('music-list');
const musicTrackCount = byId('music-track-count');
const musicListTemplate = byId('music-list-template');
const musicVolume = byId('music-volume');
const musicVolumeValue = byId('music-volume-value');
const musicNote = byId('music-note');
const musicDirectory = new URL('./', document.baseURI);

function toMusicUrl(file) {
  if (typeof file !== 'string' || !file.trim()) return null;
  try {
    const url = new URL(file, musicDirectory);
    return url.href.startsWith(musicDirectory.href) ? url.href : null;
  } catch {
    return null;
  }
}

const configuredTracks = Array.isArray(content.musicTracks) ? content.musicTracks : [];
const musicTracks = configuredTracks.flatMap((track, index) => {
  const url = toMusicUrl(track?.file);
  if (!url) return [];
  return [{
    id: track.id,
    title: String(track.title || `Трек ${index + 1}`),
    artist: typeof track.artist === 'string' ? track.artist.trim() : '',
    duration: Number.isInteger(track.duration) && track.duration > 0 ? track.duration : 0,
    cover: toMusicUrl(track.cover),
    artwork: typeof track.artwork === 'string' ? track.artwork : '',
    url,
  }];
});
const fallbackMusicUrl = toMusicUrl(content.musicFile);
if (!musicTracks.length && fallbackMusicUrl) musicTracks.push({ title: 'Музыка', url: fallbackMusicUrl });

const music = new Audio();
music.preload = 'none';
music.loop = musicTracks.length === 1;
let musicIndex = 0;
let musicRequest = 0;

function showMusicCover(frame, track) {
  frame.dataset.artwork = track?.artwork || '';
  frame.replaceChildren();
  if (!track?.cover) return;
  const image = new Image();
  image.alt = '';
  image.addEventListener('error', () => image.remove(), { once: true });
  image.decoding = 'async';
  if (musicList.contains(frame) || frame.closest('.music-list-track')) image.dataset.songCover = track.cover;
  else image.src = track.cover;
  frame.append(image);
}

const musicRows = musicTracks.map((track, index) => {
  const entry = musicListTemplate.content.cloneNode(true);
  const row = entry.querySelector('.music-list-track');
  const artist = row.querySelector('.music-artist');
  row.querySelector('.music-title').textContent = track.title;
  artist.textContent = track.artist || '';
  artist.hidden = !track.artist;
  const duration = row.querySelector('.music-duration');
  duration.hidden = !track.duration;
  if (track.duration) {
    const minutes = Math.floor(track.duration / 60);
    const seconds = String(track.duration % 60).padStart(2, '0');
    duration.textContent = `${minutes}:${seconds}`;
  }
  showMusicCover(row.querySelector('.music-cover'), track);
  row.addEventListener('click', () => {
    if (index !== musicIndex) selectMusicTrack(index, true);
    else if (music.paused) startMusic();
  });
  musicList.append(entry);
  return row;
});
const trackCountWords = { one: 'трек', few: 'трека', many: 'треков' };
const trackCountForm = new Intl.PluralRules('ru').select(musicTracks.length);
musicTrackCount.textContent = `${musicTracks.length} ${trackCountWords[trackCountForm]}`;
musicPrevious.disabled = musicNext.disabled = musicTracks.length < 2;
musicToggle.disabled = musicOptionsToggle.disabled = musicVolume.disabled = !musicTracks.length;

function showMusicTrack() {
  const track = musicTracks[musicIndex];
  musicCurrent.textContent = track?.title || 'Без музыки';
  musicArtist.textContent = track?.artist || '';
  musicArtist.hidden = !track?.artist;
  showMusicCover(musicCover, track);
  const trackLabel = [track?.title, track?.artist].filter(Boolean).join(' · ');
  musicOptionsToggle.title = trackLabel || 'Музыка не добавлена';
  musicOptionsToggle.setAttribute('aria-label', trackLabel ? `${trackLabel}. Плейлист` : 'Музыка не добавлена');
  musicRows.forEach((row, index) => {
    if (index === musicIndex) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
  });
  showMusicPlayback();
}

function showMusicPlayback() {
  const playing = !music.paused && !music.ended;
  const label = playing ? 'Поставить музыку на паузу' : 'Включить музыку';
  musicToggle.dataset.playing = String(playing);
  musicToggle.title = label;
  musicToggle.setAttribute('aria-label', label);
  musicRows.forEach((row, index) => {
    row.dataset.playing = String(playing && index === musicIndex);
  });
  updateAlbumSong();
}

// The album-only song is playable on demand, outside the playlist and its queue.
// Probe its local metadata only when its spread is opened. A missing file leaves
// the photograph and dedication intact, without a broken play button.
const soundtrack = content.album.soundtrack;
const albumPreview = new Audio();
albumPreview.preload = 'metadata';
albumPreview.addEventListener('loadedmetadata', () => {
  musicTracks.push({ ...soundtrack, url: albumPreview.src, cover: toMusicUrl(soundtrack.cover) });
  if (albumDialog.open && albumSpreads[albumIndex].song === soundtrack.id) setAlbumSong(soundtrack.id);
}, { once: true });

function setAlbumSong(id) {
  if (id && id === soundtrack?.id && !albumPreview.src) {
    const url = toMusicUrl(soundtrack.file);
    if (url) albumPreview.src = url;
  }
  albumSongIndex = id ? musicTracks.findIndex(track => track.id === id) : -1;
  const track = musicTracks[albumSongIndex];
  albumSong.hidden = !track;
  showMusicCover(albumSongCover, track);
  if (!track) return;
  albumSong.querySelector('.music-title').textContent = track.title;
  albumSong.querySelector('.music-artist').textContent = track.artist;
  updateAlbumSong();
}

function updateAlbumSong() {
  const track = musicTracks[albumSongIndex];
  if (!track) return;
  const playing = musicIndex === albumSongIndex && !music.paused && !music.ended;
  albumSong.dataset.playing = String(playing);
  const action = playing ? 'Поставить на паузу' : 'Включить';
  albumSong.setAttribute('aria-label', `${action} ${track.title} · ${track.artist}`);
}

albumSong.addEventListener('click', () => {
  if (albumSongIndex !== musicIndex) selectMusicTrack(albumSongIndex, true);
  else if (music.paused) startMusic();
  else pauseMusic();
});

function setMusicOptions(open) {
  if (open) musicNote.textContent = '';
  if(open) musicList.querySelectorAll('img[data-song-cover]').forEach(img=>{
    img.src=img.dataset.songCover;
    delete img.dataset.songCover;
  });
  musicOptions.hidden = !open;
  musicOptionsToggle.setAttribute('aria-expanded', String(open));
}

function showMusicError() {
  pauseMusic();
  showMusicPlayback();
  const restoreFocus = musicOptions.contains(document.activeElement);
  setMusicOptions(false);
  if (restoreFocus) musicOptionsToggle.focus({ preventScroll: true });
  musicNote.textContent = 'Не удалось воспроизвести этот трек. Выбери другой в плейлисте или повтори попытку чуть позже.';
}

function startMusic() {
  const track = musicTracks[musicIndex];
  if (!track) return;
  gift.pause(pocketVideo);
  const request = ++musicRequest;
  musicNote.textContent = '';
  gift.play(music,track.url).catch((error) => {
    if (request === musicRequest && error.name !== 'AbortError') showMusicError();
  });
}

function pauseMusic() {
  musicRequest += 1;
  gift.pause(music);
}

function selectMusicTrack(index, resume = !music.paused) {
  if (!musicTracks[index] || index === musicIndex) return;
  pauseMusic();
  musicIndex = index;
  music.currentTime = 0;
  musicNote.textContent = '';
  showMusicTrack();
  if (resume) startMusic();
}

function nextMusicIndex(direction) {
  const count = musicRows.length;
  if (musicIndex >= count) return direction < 0 ? count - 1 : 0;
  return (musicIndex + direction + count) % count;
}

musicToggle.addEventListener('click', () => {
  if (music.paused) startMusic();
  else pauseMusic();
});
musicPrevious.addEventListener('click', () => selectMusicTrack(nextMusicIndex(-1)));
musicNext.addEventListener('click', () => selectMusicTrack(nextMusicIndex(1)));
function applyMusicVolume() {
  const volume = Number(musicVolume.value) / 100;
  music.volume = volume;
  const percentage = `${musicVolume.value}%`;
  musicVolumeValue.textContent = percentage;
  musicVolume.setAttribute('aria-valuetext', percentage);
  musicVolume.style.setProperty('--volume', percentage);
}

musicVolume.addEventListener('input', applyMusicVolume);
music.addEventListener('play', () => {
  if (!music.paused && !pocketVideo.paused) pocketVideo.pause();
  showMusicPlayback();
});
music.addEventListener('pause', showMusicPlayback);
music.addEventListener('error', () => {
  if (music.error && gift.matches(music,musicTracks[musicIndex]?.url)) showMusicError();
});
music.addEventListener('ended', () => {
  showMusicPlayback();
  if (pocketVideo.paused && musicRows.length > 1 && musicIndex < musicRows.length && gift.matches(music,musicTracks[musicIndex]?.url)) {
    selectMusicTrack(nextMusicIndex(1), true);
  }
});

musicOptionsToggle.addEventListener('click', () => {
  const opening = musicOptions.hidden;
  setMusicOptions(opening);
  if (opening) {
    const currentRow = musicRows[musicIndex];
    currentRow?.focus({ preventScroll: true });
    currentRow?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
});
musicPlayer.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !musicOptions.hidden) {
    event.preventDefault();
    setMusicOptions(false);
    musicOptionsToggle.focus();
  }
});
musicPlayer.addEventListener('focusout', (event) => {
  if (event.relatedTarget && !musicPlayer.contains(event.relatedTarget)) setMusicOptions(false);
});
document.addEventListener('pointerdown', (event) => {
  if (!musicOptions.hidden && !musicPlayer.contains(event.target)) setMusicOptions(false);
});

applyMusicVolume();
showMusicTrack();

{ const cover=document.querySelector('.paw-subject'); const done=()=>cover.parentElement.classList.add('is-sharp'); if(cover.complete && cover.naturalWidth)done();else cover.addEventListener('load',done,{once:true}); }

{const showSky=()=>document.body.classList.add('show-sky');
 if(scrollY>0 || location.hash || document.querySelector('.hero-stage').getBoundingClientRect().bottom<innerHeight-24) showSky();
 else {window.addEventListener('scroll',showSky,{once:true,passive:true}); window.addEventListener('resize',showSky,{once:true});}}
