import React from 'react';
import { Composition } from 'remotion';
import { DEFAULT_MARKDOWN } from '../lib/defaultMarkdown';
import { parseCodemoMarkdown } from '../lib/parser';
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from '../lib/types';
import { CodemoVideo, type CodemoVideoProps } from './CodemoVideo';

const defaultProject = parseCodemoMarkdown(DEFAULT_MARKDOWN);

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="CodemoVideo"
      component={CodemoVideo as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={defaultProject.totalFrames}
      fps={VIDEO_FPS}
      width={VIDEO_WIDTH}
      height={VIDEO_HEIGHT}
      defaultProps={
        {
          project: defaultProject,
          highlightedCode: {},
        } satisfies CodemoVideoProps
      }
      calculateMetadata={({ props }: { props: Record<string, unknown> }) => {
        const typed = props as unknown as CodemoVideoProps;
        return {
          durationInFrames: typed.project?.totalFrames ?? defaultProject.totalFrames,
        };
      }}
    />
  );
};
