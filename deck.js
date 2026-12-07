(() => {
  'use strict';

  const board = document.querySelector('.artboard');
  const front = board?.querySelector('.snapshot');
  if (!front || board.classList.contains('has-deck')) return;
  const stage = document.createElement('div');
  stage.className = 'deck-stage';
  front.replaceWith(stage);
  stage.append(front);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const price = new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2});
  const nav = document.createElement('div');
  const count = document.createElement('span');
  const frontImage = front.querySelector('img');
  const variants = new Map();
  for (const image of document.querySelectorAll('#catalog img[srcset]')) {
    variants.set(image.src, image.getAttribute('srcset'));
  }
  nav.className = 'deck-nav';
  nav.setAttribute('role', 'group');
  nav.setAttribute('aria-label', 'Choose a featured product');
  count.className = 'deck-counter';
  count.setAttribute('aria-live', 'polite');
  count.setAttribute('aria-atomic', 'true');
  board.append(nav);
  board.classList.add('has-deck');
  let items = [];
  let index = 0;
  let departure;
  let frontMotion;
  let pointer;
  let suppressClickUntil = 0;

  function setPhoto(image, item, sizes, small = false) {
    const srcset = variants.get(new URL(item.image, location.href).href);
    if (srcset && !window.PICKNSTEAL_PORTABLE) {
      image.sizes = sizes;
      image.srcset = srcset;
      if (small) {
        const first = srcset.split(',')[0].trim().split(/\s+/)[0];
        if (first) { image.src = first; return; }
      }
    } else {
      image.removeAttribute('srcset');
      image.removeAttribute('sizes');
    }
    image.src = item.image;
  }

  function clearTransition() {
    departure?.remove();
    departure = null;
    frontMotion?.cancel();
    frontMotion = null;
  }

  function show(nextIndex, direction = 0) {
    if (!items.length) return;
    clearTransition();
    const animate = direction && !reduced.matches && front.animate && frontImage.complete;
    if (animate) {
      departure = front.cloneNode(true);
      departure.classList.add('deck-departure');
      departure.removeAttribute('href');
      departure.removeAttribute('aria-label');
      departure.setAttribute('aria-hidden', 'true');
      departure.inert = true;
      front.after(departure);
    }
    index = (nextIndex + items.length) % items.length;
    const item = items[index];
    setPhoto(frontImage, item, '(max-width: 470px) 43vw, 272px');
    frontImage.alt = item.alt || item.name;
    front.href = '#pick/' + encodeURIComponent(item.id);
    front.setAttribute('aria-label', 'View ' + item.name + ', ' + price.format(item.price));
    front.querySelector('strong').textContent = item.name;
    front.querySelector('.snap-price').textContent = price.format(item.price);
    count.textContent = (index + 1) + ' / ' + items.length;
    for (const button of nav.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.slide) === index));
    }
    if (!animate) return;
    const old = departure;
    const slideOut = old.animate([
      {opacity: 1, transform: 'translateX(0)'},
      {opacity: 0, transform: 'translateX(' + (-2.5 * direction) + '%)'}
    ], {duration: 220, easing: 'ease-out', fill: 'forwards'});
    slideOut.onfinish = () => { old.remove(); if (departure === old) departure = null; };
    frontMotion = front.animate([
      {transform: 'translateX(' + (3.5 * direction) + '%)'},
      {transform: 'translateX(0)'}
    ], {duration: 300, easing: 'cubic-bezier(.2,.7,.25,1)'});
  }

  function setCatalog(source) {
    if (!Array.isArray(source)) return;
    const current = items[index]?.id;
    const focusedThumb = nav.contains(document.activeElement);
    items = source.filter(item => item?.id && item.name && item.image).slice(0, 3);
    nav.replaceChildren();
    board.hidden = !items.length;
    const strip = board.closest('.feature-strip');
    if (strip) strip.hidden = !items.length;
    nav.hidden = items.length < 2;
    if (!items.length) { clearTransition(); return; }
    const buttons = items.map((item, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'deck-thumb';
      button.dataset.slide = i;
      button.setAttribute('aria-label', 'Show ' + item.name);
      button.title = item.name;
      const image = document.createElement('img');
      image.alt = '';
      image.width = image.height = 44;
      setPhoto(image, item, '44px', true);
      button.append(image);
      return button;
    });
    nav.append(...buttons, count);
    show(Math.max(0, items.findIndex(item => item.id === current)));
    if (focusedThumb) buttons[index].focus({preventScroll: true});
  }

  nav.addEventListener('click', event => {
    const button = event.target.closest('button[data-slide]');
    if (!button) return;
    const next = Number(button.dataset.slide);
    if (next !== index) show(next, Math.sign(next - index));
  });
  board.addEventListener('keydown', event => {
    if (items.length < 2 || event.altKey || event.ctrlKey || event.metaKey) return;
    const keys = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: items.length - 1};
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    const next = keys[event.key];
    if (next !== index) show(next, Math.sign(next - index));
    if (nav.contains(event.target)) nav.querySelector('[aria-pressed="true"]').focus();
  });
  stage.addEventListener('dragstart', event => event.preventDefault());
  stage.addEventListener('pointerdown', event => {
    if (items.length < 2 || !event.isPrimary || event.button !== 0) return;
    pointer = {id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false};
  });
  stage.addEventListener('pointermove', event => {
    if (!pointer || event.pointerId !== pointer.id) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.dragged && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      pointer.dragged = true;
      stage.setPointerCapture(event.pointerId);
    }
    if (!pointer.dragged || reduced.matches) return;
    const amount = Math.max(-15, Math.min(15, dx / 4));
    stage.classList.add('is-dragging');
    front.style.setProperty('--deck-drag', amount + 'px');
  });
  function finishGesture(event) {
    if (!pointer || event.pointerId !== pointer.id) return;
    const gesture = pointer;
    pointer = null;
    stage.classList.remove('is-dragging');
    front.style.removeProperty('--deck-drag');
    if (!gesture.dragged) return;
    suppressClickUntil = performance.now() + 360;
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (event.type === 'pointerup' && Math.abs(dx) >= 38 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      const step = dx < 0 ? 1 : -1;
      show(index + step, step);
    }
  }
  window.addEventListener('pointerup', finishGesture);
  window.addEventListener('pointercancel', finishGesture);
  stage.addEventListener('click', event => {
    if (event.detail > 0 && performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
  reduced.addEventListener('change', () => { if (reduced.matches) clearTransition(); });
  window.addEventListener('picknsteal:catalog', event => setCatalog(event.detail));
  setCatalog(window.pickNstealCatalog || window.PICKS);
})();
