(function () {
  try {
    var t = localStorage.getItem('fcpro_theme');
    if (t) document.documentElement.setAttribute('data-theme', t);
    if (localStorage.getItem('fcpro_reduce_motion') === '1') {
      document.documentElement.setAttribute('data-reduce-motion', 'true');
    }
  } catch (e) {}
})();
