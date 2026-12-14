import type { ReactNode } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { AstryxScope } from './AstryxScope';

interface Props {
  status: 'info' | 'warning' | 'error' | 'success';
  /** What happened. */
  title: ReactNode;
  /** What to do about it. */
  description?: ReactNode;
  /** One button that fixes it. */
  action?: { label: string; onClick: () => void };
}

/** A message that stays until the problem is gone: the camera stopped, something couldn't be saved. */
export function Notice({ status, title, description, action }: Props) {
  return (
    <AstryxScope>
      <Banner
        status={status}
        title={title}
        description={description}
        collapsible={false}
        endContent={action && <Button label={action.label} size="sm" onClick={action.onClick} />}
      />
    </AstryxScope>
  );
}
