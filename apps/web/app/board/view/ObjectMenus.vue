<script setup lang="ts">
import ConnectDialog from '~/connectors/ConnectDialog.vue';
import NextObjectMenu from '~/connectors/NextObjectMenu.vue';
import CropDialog from '~/kinds/image/CropDialog.vue';
import AssignPanel from '~/people/AssignPanel.vue';
import DeleteDialog from '~/selection/DeleteDialog.vue';
import MeasuresPanel from '~/selection/MeasuresPanel.vue';
import ObjectMenu from '~/selection/ObjectMenu.vue';
import { useBoardMeasures } from './measures';
import { useBoardMenuEndings } from './menu-endings';
import { isConnectable } from '~/connectors/connect-objects';
import type { BoardCore } from './core';

/** Menus and dialogs for objects. */
const { core } = defineProps<{ core: BoardCore }>();
const { board, incognito } = toRefs(core.props);
const { menu, deleting, informing, assigning, isSelectingSeveral } = core.state;
const { level } = core.habits;
const { selected, isHidden, others } = core.objects;
const { pictures } = core.contents;
const { people, loadNamedPeople } = core.naming;
const { cropped, clearing, isAnchored } = core.movable;
const { connecting } = core.connecting;
const { undoOffer, change } = core.undoing;
const { reactions, presentPeople } = core.arranging;
const { placing } = core.figures;
const { counts } = core.assigning;
const { hold, assign, release } = core.holding;
const { ownId } = core.pads;
const { commandContext } = core.commands;
const { assigned, endAssigning, endDeleting, closeMenu } = useBoardMenuEndings(core);
const { areChangesOnTheirWay, endInforming, measured, endMeasuring } = useBoardMeasures(core);
const { act } = core.act;
const { noticeMoreUsed } = core.palette;
const { rarePart } = core.later;
const ObjectInfoPanel = rarePart(() => import('~/selection/ObjectInfoPanel.vue'));
const ClearDialog = rarePart(() => import('~/clearing/ClearDialog.vue'));
</script>

<template>
  <ObjectMenu
    v-if="menu"
    :at="menu"
    :level="level"
    :context="commandContext"
    :is-several="isSelectingSeveral"
    @act="act"
    @more="noticeMoreUsed"
    @close="closeMenu"
  />
  <ObjectInfoPanel
    v-if="informing && board.recordsChanges && incognito === null"
    :at="informing.at"
    :board="board.id"
    :object="informing.object"
    :is-saving="areChangesOnTheirWay"
    @close="endInforming"
  />
  <AssignPanel
    v-if="assigning && assigned.length > 0"
    :at="assigning.at"
    :beside="assigning.beside ?? null"
    :objects="assigned"
    :own="ownId"
    :present="presentPeople"
    :known="people.last"
    :recent="placing?.recent.value ?? []"
    :counts="counts ?? new Map()"
    :load-people="loadNamedPeople"
    @assign="assign($event, assigning.objects)"
    @release="release($event, assigning.objects)"
    @hold="hold"
    @close="endAssigning"
  />
  <NextObjectMenu
    v-if="connecting.offer.value"
    :at="connecting.offer.value.at"
    @choose="connecting.choose"
    @close="connecting.leave"
  />
  <ConnectDialog
    v-if="connecting.search.value"
    :objects="
      [...selected, ...others].filter((object) => isConnectable(object) && !isHidden(object.id))
    "
    :start="connecting.search.value.start"
    @connect="connecting.link"
    @close="connecting.stop"
  />
  <MeasuresPanel
    v-if="measured"
    :at="measured.at"
    :object="measured.object"
    :outer="measured.outer"
    :height="measured.outer.height"
    :is-anchored="isAnchored(measured.object)"
    @run="core.desk?.engine.run($event)"
    @change="change"
    @close="endMeasuring"
  />
  <DeleteDialog
    v-if="deleting"
    :count="deleting.count"
    @confirm="endDeleting(true)"
    @close="endDeleting(false)"
  />
  <ClearDialog
    v-if="clearing"
    :board="board.id"
    :chosen="clearing"
    :session="() => core.desk?.session ?? null"
    :reactions="reactions.byNote.value"
    @done="undoOffer.show($event)"
    @close="clearing = null"
  />
  <CropDialog
    v-if="cropped"
    :image="cropped"
    :load="pictures.load"
    @change="change"
    @close="cropped = null"
  />
</template>
