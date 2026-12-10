import { Fragment, memo, useState } from 'react';
import { messagePresentation, type YouTubeVideo } from './messageLinks';

// Ordinary anchors: the browser or OS chooses the browser tab or an installed app. No opener, no referrer.
const external = { target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer' } as const;

/**
 * Message text as React text nodes and validated anchors (WEB-LINKS-01). Memoized on the content so the
 * chats' one-second timer renders neither reparse it nor touch the preview image.
 * `data-message-link` lets `ReplySwipe` start a reply swipe on a link without capturing a plain tap.
 */
export const MessageText = memo(function MessageText({ content }: { content: string }) {
  const { segments, video } = messagePresentation(content);
  return <>
    <p>{segments.map((segment, index) => segment.href === undefined
      ? <Fragment key={index}>{segment.text}</Fragment>
      : <a key={index} className="chat-link" href={segment.href} data-message-link="" {...external}>{segment.text}</a>)}</p>
    {video && <YouTubePreview key={video.id} video={video}/>}
  </>;
});

/**
 * A thumbnail built only from the validated video ID, loaded lazily without a referrer and never retried.
 * The 16:9 frame is reserved before loading, so loading or failing never changes the bubble's height.
 */
function YouTubePreview({ video }: { video: YouTubeVideo }) {
  const [failed, setFailed] = useState(false);
  return <a className="chat-link-preview" href={video.href} data-message-link="" aria-label="Abrir video en YouTube" {...external}>
    <span className="chat-link-preview-media" data-failed={failed ? '' : undefined}>
      {!failed && <img src={video.thumbnail} alt="" loading="lazy" decoding="async" fetchPriority="low" referrerPolicy="no-referrer" draggable={false}
        onError={() => setFailed(true)}
        // YouTube answers unknown IDs with a 120 × 90 placeholder; show the neutral frame instead.
        onLoad={event => { if (event.currentTarget.naturalWidth > 0 && event.currentTarget.naturalWidth <= 120) setFailed(true); }}/>}
      <span className="chat-link-preview-play" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M9 7.5v9l7.5-4.5z"/></svg></span>
    </span>
    <span className="chat-link-preview-label">YouTube</span>
  </a>;
}
