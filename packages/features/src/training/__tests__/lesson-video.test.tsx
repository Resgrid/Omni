import '../../calls/__tests__/test-setup';

import { useTrainingStore } from '@resgrid/data';
import type { LmsCourseResult, LmsLessonData } from '@resgrid/models';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import React from 'react';

import { activateVariant, hidden } from '../../calls/__tests__/test-utils';
import { LinkedVideoPlayer } from '../components/linked-video-player';
import { lessonVideo, parseVideoPageMessage, resumePosition, videoFilePage, videoFileType } from '../lib/lesson-video';
import CoursePlayerScreen from '../screens/course-player';

const mockFetchCaptions = jest.fn(async (_url: string) => 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nCheck the scene\n');

jest.mock('@resgrid/data', () => ({ ...jest.requireActual('@resgrid/data'), fetchSignedCaptions: (url: string) => mockFetchCaptions(url) }));

jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn(), openBrowserAsync: jest.fn(async () => ({ type: 'opened' })), openAuthSessionAsync: jest.fn() }));

const ACADEMY = 'https://github.com/Resgrid/academy/releases/download/academy-media/abc.mp4';
const YOUTUBE = 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ';
const CAPTIONS = [{ Locale: 'en', Label: 'English', Url: 'https://academy.resgrid.com/topics/00-start/captions.vtt' }];

const video = (VideoSource: string | null, VideoUrl: string | null) => lessonVideo({ Kind: 'Video', VideoSource, VideoUrl });

const time = (position: number, duration = 100) => ({ nativeEvent: { data: JSON.stringify({ type: 'time', position, duration }) } });

beforeEach(() => {
  jest.clearAllMocks();
  activateVariant('responder');
});

describe('lessonVideo', () => {
  it('plays hosted, Academy, YouTube and Vimeo videos in the app', () => {
    expect(video('Hosted', null)).toEqual({ kind: 'hosted' });
    expect(video('Academy', ACADEMY)).toEqual({ kind: 'file', url: ACADEMY });
    expect(video('Embed', YOUTUBE)).toEqual({ kind: 'embed', url: `${YOUTUBE}?playsinline=1&rel=0`, pageUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' });
    expect(video('Embed', 'https://player.vimeo.com/video/76979871')).toEqual({ kind: 'embed', url: 'https://player.vimeo.com/video/76979871', pageUrl: 'https://vimeo.com/76979871' });
  });

  it('leaves sites that need their own sign-in to the browser, and look-alike hosts out of the frame', () => {
    expect(video('Embed', 'https://teams.microsoft.com/l/meetup')?.kind).toBe('link');
    expect(video('Embed', 'https://www.youtube.com.evil.test/embed/aqz-KE-bpKQ')?.kind).toBe('link');
    expect(video('Academy', 'http://academy.test/a.mp4')).toBeNull();
    expect(video('Academy', null)).toBeNull();
    expect(lessonVideo({ Kind: 'Scorm', VideoSource: null, VideoUrl: ACADEMY })).toBeNull();
  });
});

describe('the player page', () => {
  it('declares the file type, since the server does not, and escapes what goes into it', () => {
    expect(videoFilePage(ACADEMY, 12)).toContain(`<source src="${ACADEMY}" type="video/mp4">`);
    expect(videoFilePage(ACADEMY, 12)).toContain('var startAt=12;');
    expect(videoFilePage(ACADEMY, Number.NaN)).toContain('var startAt=0;');
    expect(videoFileType('https://a.test/v.webm?x=1')).toBe('video/webm');
    expect(videoFilePage('https://a.test/"><script>x</script>', 0)).not.toContain('"><script>x');
  });

  it('takes only its own well-formed messages', () => {
    expect(parseVideoPageMessage('{"type":"time","position":3,"duration":9}')).toEqual({ type: 'time', position: 3, duration: 9 });
    expect(parseVideoPageMessage('{"type":"error"}')).toEqual({ type: 'error' });
    expect(parseVideoPageMessage('{"type":"time","position":"3","duration":9}')).toBeNull();
    expect(parseVideoPageMessage('nonsense')).toBeNull();
  });

  it('starts over when the member left off at the end', () => {
    expect(resumePosition(40, 100)).toBe(40);
    expect(resumePosition(98, 100)).toBe(0);
    expect(resumePosition(40, Number.NaN)).toBe(0);
  });
});

describe('LinkedVideoPlayer', () => {
  it('plays an Academy video in the app, with captions, and reports its position without reloading the page', async () => {
    const onProgress = jest.fn();
    await render(<LinkedVideoPlayer video={{ kind: 'file', url: ACADEMY }} title="Start" lessonCaptions={CAPTIONS} resumeAt={30} onProgress={onProgress} />);
    const page = screen.getByTestId('webview-html', hidden).props.children;
    expect(page).toContain('var startAt=30;');
    await waitFor(() => expect(mockFetchCaptions).toHaveBeenCalledWith(CAPTIONS[0]?.Url));
    await fireEvent(screen.getByTestId('lesson-video-file', hidden), 'message', time(2));
    expect(onProgress).toHaveBeenLastCalledWith(2, 100);
    expect(screen.getByTestId('lesson-video-cue', hidden).props.children).toBe('Check the scene');
    expect(screen.getByTestId('webview-html', hidden).props.children).toBe(page);
    expect(screen.queryByTestId('lesson-video-browser', hidden)).toBeNull();
  });

  it('offers a retry from where it was, and the browser, when the file does not play', async () => {
    await render(<LinkedVideoPlayer video={{ kind: 'file', url: ACADEMY }} title="Start" lessonCaptions={[]} resumeAt={0} onProgress={jest.fn()} />);
    await fireEvent(screen.getByTestId('lesson-video-file', hidden), 'message', time(44));
    await fireEvent(screen.getByTestId('lesson-video-file', hidden), 'message', { nativeEvent: { data: '{"type":"error"}' } });
    await fireEvent.press(screen.getByTestId('lesson-video-browser', hidden));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(ACADEMY);
    await fireEvent.press(screen.getByTestId('lesson-video-retry', hidden));
    expect(screen.getByTestId('webview-html', hidden).props.children).toContain('var startAt=44;');
  });

  it('frames YouTube on a page that identifies the app, and sends other pages to the browser', async () => {
    const embed = video('Embed', YOUTUBE);

    if (embed?.kind !== 'embed') throw new Error('expected an embed');
    await render(<LinkedVideoPlayer video={embed} title="Start" lessonCaptions={[]} resumeAt={0} onProgress={jest.fn()} />);
    const view = screen.getByTestId('lesson-video-embed', hidden);
    const shouldStart = view.props.onShouldStartLoadWithRequest;
    expect(shouldStart({ url: 'https://com.wavetech.resgrid/', isTopFrame: true })).toBe(true);
    expect(shouldStart({ url: embed.url, isTopFrame: false })).toBe(true);
    expect(shouldStart({ url: embed.pageUrl, isTopFrame: true })).toBe(false);
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith(embed.pageUrl);
    await fireEvent.press(screen.getByTestId('lesson-video-browser', hidden));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledTimes(2);
  });
});

describe('CoursePlayerScreen', () => {
  const lesson: LmsLessonData = {
    LessonId: 2,
    ModuleId: 1,
    ModuleTitle: 'Module',
    Title: 'Start',
    Kind: 'Video',
    IsRequired: true,
    IsLocked: false,
    Progress: 'NotStarted',
    SeatSeconds: 0,
    MinimumSeatSeconds: 0,
    VideoPositionSeconds: 0,
    WatchedPercent: 0,
    RequiredWatchPercent: 80,
    ContentHtml: null,
    VideoSource: 'Academy',
    VideoUrl: ACADEMY,
    TranscriptText: null,
    DocumentUrl: null,
    FreeResponsePrompt: null,
    FileRequestPrompt: null,
    MayAnswerOffline: false,
    AvailableOffline: false,
  };

  it('tells Core how much was watched before it asks to complete the lesson', async () => {
    const calls: string[] = [];

    const saveProgress = jest.fn(async () => {
      calls.push('progress');
    });

    const completeLesson = jest.fn(async () => {
      calls.push('complete');

      return { value: { CourseCompleted: false }, error: null };
    });

    // SAFETY: a test double: only the state and actions the screen uses.
    const course = { Course: { Title: 'Course', ProgressPercent: 0 }, CurrentLessonId: 2, Lessons: [lesson] } as LmsCourseResult;
    // SAFETY: a test double: only the state and actions the screen uses.
    useTrainingStore.setState({ coursesByEnrollment: { 5: course }, fetchCourse: jest.fn(async () => undefined), saveProgress, completeLesson } as never);
    await render(<CoursePlayerScreen enrollmentId={5} />);
    expect(screen.queryByTestId('course-lesson-video', hidden)).toBeNull();
    await fireEvent(screen.getByTestId('lesson-video-file', hidden), 'message', time(90));
    // The course is read again (new objects): what was watched is kept.
    await act(async () => useTrainingStore.setState({ coursesByEnrollment: { 5: { ...course, Lessons: [{ ...lesson }] } } }));
    await fireEvent.press(screen.getByTestId('course-lesson-complete', hidden));
    await waitFor(() => expect(completeLesson).toHaveBeenCalled());
    expect(calls.slice(0, 2)).toEqual(['progress', 'complete']);
    expect(saveProgress).toHaveBeenCalledWith(5, 2, expect.any(Number), { positionSeconds: 90, watchedPercent: 90 });
  });
});
