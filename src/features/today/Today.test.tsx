import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { addDays, toLocalDate, toLocalTime } from '../../domain/dates';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { logFood } from '../../services/entries';
import { useUi } from '../../state/ui';
import { renderApp } from '../../test/renderApp';

const today = () => toLocalDate(new Date());

async function oats() {
  return repos.foods.add({
    name: 'Овсяные хлопья',
    per100g: { kcal: 380, protein: 13, fat: 6.5, carbs: 67 },
    servings: [],
    source: 'base',
    verified: true,
  });
}

describe('Today', () => {
  it('shows the seasonal layer automatically even with an old disabled preference', async () => {
    await repos.settings.set('skyEffects', false);
    const { container } = await renderApp('/');
    await waitFor(() => expect(container.querySelector('[data-season]')).toBeInTheDocument());
  });

  it('adds a frequent food in 3 taps (FAB → food → Добавить)', async () => {
    useUi.setState({ date: today() });
    const f = await oats();
    // Eaten around this time yesterday → becomes "frequent now".
    await logFood(repos, f, 60, { date: addDays(today(), -1), time: toLocalTime(new Date()) });
    const user = userEvent.setup();
    const { router } = await renderApp('/');
    let taps = 0;
    await user.click(await screen.findByRole('button', { name: ru.add.fab }));
    taps++;
    await user.click(await screen.findByRole('link', { name: /Овсяные хлопья/ }));
    taps++;
    await user.click(await screen.findByRole('button', { name: ru.portion.add }));
    taps++;
    expect(taps).toBe(3);
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    const list = await repos.entries.byDate(today());
    expect(list).toHaveLength(1);
    expect(list[0]!.items[0]!.grams).toBe(60);
  });

  it('stacks entries within 30 minutes and expands them', async () => {
    useUi.setState({ date: '2026-03-01' });
    const f = await oats();
    for (const time of ['08:00', '08:20', '08:45', '13:00'])
      await logFood(repos, f, 50, { date: '2026-03-01', time });
    const user = userEvent.setup();
    await renderApp('/');
    const stack = await screen.findByText('×3');
    expect(screen.getAllByRole('button', { name: ru.today.actions })).toHaveLength(1);
    await user.click(stack);
    expect(screen.getAllByRole('button', { name: ru.today.actions })).toHaveLength(4);
  });

  it('deletes from the menu with Undo', async () => {
    useUi.setState({ date: '2026-03-01' });
    const f = await oats();
    const e = await logFood(repos, f, 50, { date: '2026-03-01', time: '08:00' });
    const user = userEvent.setup();
    await renderApp('/');
    await user.click(await screen.findByRole('button', { name: ru.today.actions }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: ru.common.delete }));
    await waitFor(async () => expect(await repos.entries.get(e.id)).toBeUndefined());
    await user.click(await screen.findByRole('button', { name: ru.common.undo }));
    await waitFor(async () => expect(await repos.entries.get(e.id)).toBeDefined());
  });

  it('changes time from the menu', async () => {
    useUi.setState({ date: '2026-03-01' });
    const e = await logFood(repos, await oats(), 50, { date: '2026-03-01', time: '08:00' });
    const user = userEvent.setup();
    await renderApp('/');
    await user.click(await screen.findByRole('button', { name: ru.today.actions }));
    await user.click(screen.getByRole('button', { name: ru.today.changeTime }));
    fireEvent.change(screen.getByLabelText(ru.today.time), { target: { value: '09:30' } });
    await user.click(screen.getByRole('button', { name: ru.today.apply }));
    await waitFor(async () => expect((await repos.entries.get(e.id))?.time).toBe('09:30'));
  });

  it('tap on the line between two entries opens "add at time" in that gap', async () => {
    useUi.setState({ date: '2026-03-01' });
    const f = await oats();
    await logFood(repos, f, 60, { date: '2026-03-01', time: '08:00' });
    await logFood(repos, f, 60, { date: '2026-03-01', time: '14:00' });
    const user = userEvent.setup();
    await renderApp('/');
    const gaps = await screen.findAllByRole('button', { name: /Добавить на/ });
    // A gap from a past date has no "now", so it offers the middle of the gap.
    await user.click(gaps[1]!);
    expect(screen.getByRole('dialog', { name: /Добавить на 11:\d\d/ })).toBeVisible();
  });

  it('the "+" of an empty past day adds like the big "+" (no made-up time)', async () => {
    useUi.setState({ date: '2026-03-01' });
    const user = userEvent.setup();
    await renderApp('/');
    const plus = await screen.findByRole('button', { name: ru.add.fab, hidden: false });
    expect(screen.queryByRole('button', { name: /Добавить на/ })).not.toBeInTheDocument();
    await user.click(plus);
    expect(await screen.findByRole('dialog')).toBeVisible();
  });

  it('shows over-target neutrally and tracks water', async () => {
    useUi.setState({ date: '2026-03-01' });
    const f = await oats();
    await logFood(repos, f, 630, { date: '2026-03-01', time: '08:00' }); // 2394 kcal vs 2200
    const user = userEvent.setup();
    await renderApp('/');
    expect(await screen.findByText(ru.today.hero.over('194'))).toBeVisible();
    await user.click(screen.getByRole('button', { name: '+250 мл' }));
    await waitFor(async () => expect((await repos.dayMeta.get('2026-03-01')).waterMl).toBe(250));
  });

  it('water undo sits in the button row: disabled at 0, removes 250 ml, the card does not grow', async () => {
    useUi.setState({ date: '2026-03-01' });
    const user = userEvent.setup();
    await renderApp('/');
    const undo = await screen.findByRole('button', { name: '−250 мл' });
    expect(undo).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '+250 мл' }));
    await user.click(screen.getByRole('button', { name: '+500 мл' }));
    await waitFor(async () => expect((await repos.dayMeta.get('2026-03-01')).waterMl).toBe(750));
    expect(screen.getByRole('button', { name: '−250 мл' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: '−250 мл' }));
    await waitFor(async () => expect((await repos.dayMeta.get('2026-03-01')).waterMl).toBe(500));
  });

  it('switches days with arrows', async () => {
    useUi.setState({ date: today() });
    const user = userEvent.setup();
    await renderApp('/');
    await screen.findByRole('heading', { name: ru.today.today });
    await user.click(screen.getByRole('button', { name: ru.today.prevDay }));
    expect(await screen.findByRole('heading', { name: ru.today.yesterday })).toBeVisible();
  });

  it('starts the flow at the beginning when switching between days with entries', async () => {
    const day = '2026-03-01';
    const previous = addDays(day, -1);
    useUi.setState({ date: day });
    const food = await oats();
    await logFood(repos, food, 50, { date: day, time: '08:10' });
    await logFood(repos, food, 50, { date: previous, time: '09:25' });
    const user = userEvent.setup();
    await renderApp('/');
    const flow = await screen.findByTestId('day-flow');
    await within(flow).findByText('08:10');
    flow.scrollTop = 100;
    await user.click(screen.getByRole('button', { name: ru.today.prevDay }));
    await waitFor(() =>
      expect(within(screen.getByTestId('day-flow')).getByText('09:25')).toBeVisible(),
    );
    const nextFlow = screen.getByTestId('day-flow');
    expect(nextFlow).not.toBe(flow);
    expect(nextFlow.scrollTop).toBe(0);
    expect(within(nextFlow).queryByText('08:10')).toBeNull();
  });
});

describe('add flows', () => {
  it('searches the catalog and logs a portion', async () => {
    useUi.setState({ date: '2026-03-01' });
    await oats();
    const user = userEvent.setup();
    await renderApp('/add/search?date=2026-03-01&time=07:30');
    await user.type(await screen.findByLabelText(ru.search.placeholder), 'jdcz'); // "овся" in EN layout
    await user.click(await screen.findByRole('link', { name: /Овсяные хлопья/ }));
    const grams = await screen.findByLabelText(ru.portion.grams);
    await user.clear(grams);
    await user.type(grams, '45,5');
    await user.click(screen.getByRole('button', { name: ru.portion.plus }));
    await user.click(screen.getByRole('button', { name: ru.portion.add }));
    await waitFor(async () => expect(await repos.entries.byDate('2026-03-01')).toHaveLength(1));
    const [e] = await repos.entries.byDate('2026-03-01');
    expect(e).toMatchObject({ time: '07:30' });
    expect(e!.items[0]!.grams).toBe(55.5);
  });

  it('quick kcal', async () => {
    useUi.setState({ date: '2026-03-01' });
    const user = userEvent.setup();
    await renderApp('/add/quick?date=2026-03-01&time=12:00');
    await user.type(await screen.findByLabelText(ru.quick.kcal), '450');
    await user.click(screen.getByRole('button', { name: ru.quick.save }));
    await waitFor(async () =>
      expect((await repos.entries.byDate('2026-03-01'))[0]?.totals.kcal).toBe(450),
    );
  });

  it('creates a food and logs it', async () => {
    const user = userEvent.setup();
    await renderApp('/foods/new?date=2026-03-01&time=10:00&log=1');
    await user.type(await screen.findByLabelText(ru.foods.name), 'Сырники');
    await user.type(screen.getByLabelText(ru.foods.protein), '15');
    await user.type(screen.getByLabelText(ru.foods.fat), '10');
    await user.type(screen.getByLabelText(ru.foods.carbs), '20');
    await user.click(screen.getByRole('button', { name: ru.foods.saveAndLog }));
    expect(await screen.findByRole('heading', { name: 'Сырники' })).toBeVisible();
    const [f] = (await repos.foods.list()).filter((x) => x.name === 'Сырники');
    expect(f).toMatchObject({ source: 'user', verified: true, per100g: { kcal: 230 } });
  });

  it('repeats yesterday and copies a whole day', async () => {
    useUi.setState({ date: '2026-03-02' });
    const f = await oats();
    await logFood(repos, f, 50, { date: '2026-03-01', time: '08:00' });
    await logFood(repos, f, 70, { date: '2026-03-01', time: '19:00' });
    const user = userEvent.setup();
    await renderApp('/add/repeat?date=2026-03-02&time=12:00');
    await user.click(await screen.findByRole('button', { name: ru.repeat.copyDay }));
    await waitFor(async () => expect(await repos.entries.byDate('2026-03-02')).toHaveLength(2));
  });
});

describe('Diary', () => {
  it('colors days by that day goal and opens a day', async () => {
    useUi.setState({ date: '2026-03-10' });
    const f = await oats();
    await logFood(repos, f, 570, { date: '2026-03-05', time: '08:00' }); // 2166 ≈ goal 2200
    const user = userEvent.setup();
    const { router } = await renderApp('/diary');
    const cell = await screen.findByRole('button', { name: '5 марта 2026' });
    await waitFor(() => expect(cell.className).toMatch(/close/));
    await user.click(cell);
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(useUi.getState().date).toBe('2026-03-05');
  });
});

describe('Чем добрать норму', () => {
  it('suggests usual foods for what is left and opens the check screen', async () => {
    const d = today();
    useUi.setState({ date: d });
    const rice = await repos.foods.add({
      name: 'Рис с овощами',
      per100g: { kcal: 121, protein: 17, fat: 1, carbs: 3 },
      servings: [],
      source: 'base',
      verified: true,
    });
    for (const back of [1, 2, 3])
      await logFood(repos, rice, 200, { date: addDays(d, -back), time: '18:00' });
    // something else eaten today, so the card appears (what was eaten today is not offered again)
    const kefir = await repos.foods.add({
      name: 'Каша овсяная',
      per100g: { kcal: 100, protein: 3, fat: 1, carbs: 20 },
      servings: [],
      source: 'base',
      verified: true,
    });
    await logFood(repos, kefir, 100, { date: d, time: '08:00' });
    const user = userEvent.setup();
    const { router } = await renderApp('/');
    const card = (await screen.findByText(ru.today.topUp.title)).closest('section') as HTMLElement;
    expect(within(card).getByText(/Осталось/)).toBeVisible();
    await user.click(within(card).getAllByRole('button', { name: /Записать: Рис с овощами/ })[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/review'));
    expect(await screen.findByText('Рис с овощами')).toBeVisible();
  });

  it('«Что докупить» opens from the card and offers foods that need no cooking', async () => {
    const d = today();
    useUi.setState({ date: d });
    const porridge = await repos.foods.add({
      name: 'Каша овсяная',
      per100g: { kcal: 100, protein: 3, fat: 1, carbs: 20 },
      servings: [],
      source: 'base',
      verified: true,
    });
    await logFood(repos, porridge, 100, { date: d, time: '08:00' });
    const user = userEvent.setup();
    await renderApp('/');
    const card = (await screen.findByText(ru.today.topUp.title)).closest('section') as HTMLElement;
    await user.click(within(card).getByRole('link', { name: ru.today.topUp.buy }));
    await user.click(await screen.findByRole('radio', { name: ru.buy.time.none }));
    expect(screen.getByRole('radio', { name: ru.buy.time.none })).toBeChecked();
    expect((await screen.findAllByText(/без готовки/)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /^Записать:/ }).length).toBeGreaterThan(0);
  });

  it('all entries of the day are inside the flow scrolling box (the card does not stretch)', async () => {
    useUi.setState({ date: today() });
    const f = await oats();
    for (const t of ['03:10', '07:10', '08:00', '09:30', '12:00', '13:20', '15:00', '18:44']) {
      await logFood(repos, f, 50, { date: today(), time: t });
    }
    await renderApp('/');
    const box = await screen.findByTestId('day-flow');
    await waitFor(() => expect(within(box).getAllByText(/Овсяные хлопья/)).toHaveLength(8));
    // The earliest entry (03:10) comes first on the flow, before the morning one.
    const times = within(box)
      .getAllByText(/^\d\d:\d\d$/)
      .map((e) => e.textContent);
    expect(times.slice(0, 2)).toEqual(['03:10', '07:10']);
  });
});
