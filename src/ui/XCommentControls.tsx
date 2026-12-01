import { buildRawOriginalPostUrl } from '../core/mediaUtils';
import type { PlatformAdapter, UnifiedPost } from '../types';

export function XCommentControls({ adapter, post }: { adapter: PlatformAdapter; post: UnifiedPost }) {
  const status = post.commentStatus;
  const original = buildRawOriginalPostUrl(post.url);
  const allLoaded = post.metrics.replies !== undefined && (post.comments?.length || 0) >= post.metrics.replies;
  return (
    <div className="my-[6px] flex flex-wrap items-center gap-[10px] text-[11.5px]">
      <span role="status">
        {status === 'loading' ? 'Loading replies from X…'
          : status === 'empty' ? 'X shows no replies.'
          : status === 'unavailable' ? 'X hasn’t shown any new replies.'
          : post.comments?.length ? `${post.comments.length} replies loaded` : ''}
      </span>
      {status !== 'loading' && status !== 'empty' && !(status === 'ready' && allLoaded) && (
        <button type="button" className="underline" onClick={() => adapter.loadComments?.(post.id)}>
          {status === 'unavailable' ? 'Retry' : status === 'ready' ? 'Load more replies' : 'Read replies'}
        </button>
      )}
      {status && (
        <button type="button" className="underline" onClick={() => adapter.returnFromComments?.()}>
          Return to reading
        </button>
      )}
      {original && <a className="underline" href={original} target="_blank" rel="noopener noreferrer">Open original ↗</a>}
    </div>
  );
}
