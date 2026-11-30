const cards = Array.from(document.querySelectorAll('.track-card'));
const register = document.querySelector('[data-register]');
const selectedInterest = document.querySelector('[data-selected-interest]');

for (const card of cards) {
  card.addEventListener('click', () => {
    const select = card.getAttribute('aria-pressed') !== 'true';
    for (const option of cards) option.setAttribute('aria-pressed', String(select && option === card));
    const interest = select ? card.dataset.interest : '';
    register.href = interest ? `/register?${new URLSearchParams({ interest })}` : '/register';
    selectedInterest.textContent = interest ? `Selected interest: ${interest}` : '';
    selectedInterest.hidden = !interest;
  });
}

if (!matchMedia('(prefers-reduced-motion: reduce)').matches && typeof IntersectionObserver === 'function') {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('event-entered');
      observer.unobserve(entry.target);
    }
  }, { threshold: .15 });

  for (const section of document.querySelectorAll('[data-event-reveal]')) observer.observe(section);
}
