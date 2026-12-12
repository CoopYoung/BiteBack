import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ItemTags } from '@/components/ItemTags';
import type { TagChip } from '@/lib/tags';

const spicy: TagChip = {
  tag: 'spicy',
  upVotes: 4,
  downVotes: 1,
  localTagId: 'tag-1',
  myVote: 0,
};

describe('ItemTags', () => {
  it('votes and adds a tag for a line item', () => {
    const onVote = jest.fn();
    const onAdd = jest.fn();
    const screen = render(
      <ItemTags
        groups={[{ lineItemId: 'li-1', itemName: 'Taco', chips: [spicy] }]}
        isLoading={false}
        error={null}
        onRetry={() => {}}
        onVote={onVote}
        onAdd={onAdd}
      />
    );

    expect(screen.getByText('4 up · 1 down')).toBeTruthy();
    fireEvent.press(screen.getByTestId('tag-up-li-1-spicy'));
    expect(onVote).toHaveBeenCalledWith('Taco', spicy, 1);

    fireEvent.changeText(screen.getByTestId('tag-input-li-1'), 'crispy');
    fireEvent.press(screen.getByTestId('tag-add-li-1'));
    expect(onAdd).toHaveBeenCalledWith('Taco', 'li-1', 'crispy');
  });

  it('says when the receipt has no items to tag', () => {
    const screen = render(
      <ItemTags
        groups={[]}
        isLoading={false}
        error={null}
        onRetry={() => {}}
        onVote={() => {}}
        onAdd={() => {}}
      />
    );

    expect(screen.getByText('Add items to this receipt before tagging them.')).toBeTruthy();
  });
});
