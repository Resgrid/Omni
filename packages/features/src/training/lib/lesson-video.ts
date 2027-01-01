import type { LmsLessonData } from '@resgrid/models';
import { z } from 'zod';

import { framedPlayer, htmlAttribute, playerPage } from '../../video-feeds';

/** How a video lesson plays. */
export type LessonVideo =
  /** Uploaded to Core's storage: signed links from `Lms/GetLessonPlaylist`. */
  | { kind: 'hosted' }
  /** A plain video file (a Resgrid Academy video): plays in the app and reports its position. */
  | { kind: 'file'; url: string }
  /** YouTube or Vimeo: their player framed in the app. It reports no position (Core never requires a watched percent of one). */
  | { kind: 'embed'; url: string; pageUrl: string }
  /** A site that needs its own sign-in or refuses to be framed (Teams, SharePoint, Google Docs): the browser. */
  | { kind: 'link'; url: string };

/** The player for a video lesson, or null when it has nothing to play. */
export function lessonVideo(lesson: Pick<LmsLessonData, 'Kind' | 'VideoSource' | 'VideoUrl'>): LessonVideo | null {
  if (lesson.Kind !== 'Video') return null;

  if (lesson.VideoSource === 'Hosted') return { kind: 'hosted' };

  const url = lesson.VideoUrl?.trim() ?? '';

  if (!/^https:\/\//i.test(url)) return null;

  const framed = framedPlayer(url);

  if (framed) return { kind: 'embed', ...framed };

  return lesson.VideoSource === 'Academy' ? { kind: 'file', url } : { kind: 'link', url };
}

/**
 * The type a lesson's video file is declared as. Academy videos are GitHub release files, served as `application/octet-stream`: Apple's
 * player refuses them unless the page says what they are.
 */
export const videoFileType = (url: string): string => (/\.webm(?:[?#]|$)/i.test(url) ? 'video/webm' : 'video/mp4');

/** A video left this close to its end starts over (seconds). */
const END_MARGIN_SECONDS = 5;

/** Where to resume: where the member left off, or the start when that was the end. */
export const resumePosition = (startAt: number, duration: number): number => (startAt > 0 && startAt < duration - END_MARGIN_SECONDS ? startAt : 0);

/** The page the native web view plays a video file in; it posts `VideoPageMessage`s. */
export const videoFilePage = (url: string, startAt: number): string =>
  playerPage(
    `<video id="lesson-video" controls playsinline preload="metadata"><source src="${htmlAttribute(url)}" type="${videoFileType(url)}"></video><script>(function(){
var video=document.getElementById('lesson-video');var startAt=${Number.isFinite(startAt) ? Math.max(0, startAt) : 0};
function post(message){window.ReactNativeWebView.postMessage(JSON.stringify(message));}
function time(){post({type:'time',position:video.currentTime,duration:isFinite(video.duration)?video.duration:0});}
function failed(){post({type:'error'});}
video.addEventListener('loadedmetadata',function(){if(startAt>0&&startAt<video.duration-${END_MARGIN_SECONDS})video.currentTime=startAt;});
video.addEventListener('timeupdate',time);video.addEventListener('pause',time);video.addEventListener('ended',time);
video.addEventListener('error',failed);video.querySelector('source').addEventListener('error',failed);
})();</script>`
  );

const VIDEO_PAGE_MESSAGE = z.discriminatedUnion('type', [z.object({ type: z.literal('time'), position: z.number().min(0), duration: z.number().min(0) }), z.object({ type: z.literal('error') })]);

export type VideoPageMessage = z.infer<typeof VIDEO_PAGE_MESSAGE>;

/** A message from `videoFilePage`, or null when it is anything else. */
export function parseVideoPageMessage(json: string): VideoPageMessage | null {
  try {
    const parsed = VIDEO_PAGE_MESSAGE.safeParse(JSON.parse(json));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
