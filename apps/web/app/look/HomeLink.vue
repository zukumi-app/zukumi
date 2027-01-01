<template>
  <!-- A finger gets more room around the sign, which stays where it is. -->
  <RouterLink
    to="/"
    class="flex items-center rounded-sm pointer-coarse:-ms-2 pointer-coarse:-me-1 pointer-coarse:min-h-11 pointer-coarse:ps-2 pointer-coarse:pe-1"
  >
    <slot />
  </RouterLink>
</template>
