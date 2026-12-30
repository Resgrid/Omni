import { renderHook } from '@testing-library/react-native';

import { useSectionScroll } from '../hooks/use-section-scroll';

it('scrolls to just above a laid-out section, and nowhere for one that is not drawn', async () => {
  const { result } = await renderHook(() => useSectionScroll());
  const scrollTo = jest.fn();
  // SAFETY: test doubles: the hook reads only the layout's `y` and calls only `scrollTo`.
  const layout = (y: number) => ({ nativeEvent: { layout: { y } } }) as never;

  // SAFETY: as above.
  result.current.scrollRef.current = { scrollTo } as never;
  result.current.trackSection('basics', layout(120));
  result.current.trackSection('top', layout(0));

  result.current.scrollToSection('basics');
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 112, animated: true });
  result.current.scrollToSection('top');
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 0, animated: true });

  result.current.scrollToSection('gone');
  result.current.scrollToSection(null);
  expect(scrollTo).toHaveBeenCalledTimes(2);
});
