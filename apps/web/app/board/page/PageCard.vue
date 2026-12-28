<script setup lang="ts">
import { can } from '@zukumi/model';
import { mayCopy } from '~/overview/may-copy';
import type { Id, Point, Rect } from '@zukumi/model';
import type { BoardDetails, ThreadAnchor } from '@zukumi/model/service';
import type { PageCore } from './core';

/** What stands at a place of the board. */
const { core, board, tipOf, area } = defineProps<{
  core: PageCore;
  board: BoardDetails;
  tipOf: (anchor: ThreadAnchor) => Point | null;
  area: Rect;
}>();
const { right } = core.access;
const { isIncognito } = core.workshop;
const { comments, reportedComment } = core.talk;
const { viewed, versionRestored } = core.dialogs;
const { NewCommentCard, ThreadCard, VersionView } = core.parts;

function askToReport(comment: Id): void {
  const thread = comments.value?.openedThread.value?.id;
  if (thread !== undefined) reportedComment.value = { thread, comment };
}
</script>

<template>
  <VersionView
    v-if="viewed"
    :key="viewed.id"
    :board="board"
    :version="viewed"
    :may-copy="mayCopy({ ...board, right })"
    @restored="versionRestored"
    @close="viewed = null"
  />
  <component
    :is="comments.openedThread.value ? ThreadCard : NewCommentCard"
    v-if="comments?.opened.value && comments.anchor.value"
    :key="comments.draftKey.value"
    v-model:draft="comments.draft.value"
    :thread="comments.openedThread.value"
    :tip="tipOf(comments.anchor.value)"
    :area="area"
    :people="comments.people.value"
    :own="comments.own.value"
    :name-of="comments.nameOf"
    :mentionable="comments.mentionable"
    :changes="comments.changes.value"
    :may-write="can(right, 'comment')"
    :may-delete="can(right, 'delete_comments')"
    :is-paused="isIncognito"
    :is-sending="comments.isSending"
    @close="comments.close"
    @send="comments.send"
    @edit="comments.edit"
    @change="comments.keepChange"
    @remove="comments.remove"
    @report="askToReport"
    @resolve="comments.resolve"
    @copy-link="comments.copyLink"
    @invite="comments.invite"
  />
</template>
