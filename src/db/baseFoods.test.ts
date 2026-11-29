describe('psyllium husk', () => {
  it('is in the catalog with its fibre (it is mostly fibre)', async () => {
    const ru = (await import('../data/ruFoods.json')).default as {
      foods: { id: string; name: string; per100g: Record<string, number> }[];
    };
    const f = ru.foods.find((x) => x.id === 'ru-psyllium');
    expect(f?.name).toMatch(/Псиллиум/);
    expect(f?.per100g.fiber).toBeGreaterThanOrEqual(75);
  });
});
