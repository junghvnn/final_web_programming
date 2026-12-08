/* =========================================================
   소문의 낙원 무빙 웹 포스터 인터랙션 (jQuery)
   - 표지 클릭              → 책을 펼침
   - 오른쪽 쪽 클릭         → 다음 장
   - 왼쪽 쪽 클릭           → 이전 장
   - 뒤표지 클릭            → 이전 장
   - 마우스가 책 영역 밖으로 → 책을 덮음
   ========================================================= */

// 문서가 다 읽힌 뒤에 실행한다.
$(function () {
  // 창 크기에 맞는 포스터 배율(가로·세로 중 작은 쪽)을 계산해 CSS 변수 --fit에 넣는다.
  function fitPoster() {
    var fit = Math.min(window.innerWidth / 1440, window.innerHeight / 760);
    document.documentElement.style.setProperty('--fit', fit);
  }
  // 창 크기가 바뀔 때마다 배율을 다시 계산하고, 처음에도 한 번 실행한다.
  $(window).on('resize', fitPoster);
  fitPoster();

  // 시간 설정 (밀리초)
  var FLIP_MS = 1000;        // 책장 한 장이 넘어가는 시간 (CSS --flip과 같은 값)
  var STAGGER_MS = 160;      // 여러 장을 넘길 때 장과 장 사이의 시작 간격
  var CLOSE_FLIP_MS = 1050;  // 덮을 때 책장 한 장이 넘어가는 시간
  var CLOSE_STAGGER_MS = 110;// 덮을 때 장과 장 사이의 시작 간격
  var LEAVE_DELAY_MS = 350;  // 마우스가 나간 뒤 덮기 시작할 때까지 기다리는 시간
  var LEAD_MS = 450;         // 뒤표지 상태에서 되돌아갈 때 책을 먼저 옮기는 시간

  // 자주 쓰는 요소를 변수에 담아 둔다.
  var $zone   = $('.book-zone');
  var $book   = $('.book');
  var $leaves = $('.leaf');
  var $hint   = $('.hint');
  var $poster = $('.poster');
  var N = $leaves.length;    // 책장 수
  var current = 0;           // 넘어간 장 수 (0 = 닫힘, N = 뒤표지만 보임)
  var tokens = [];           // 장마다 마지막으로 시작한 애니메이션 번호

  // 띠 설정: 장을 나눌 개수(STRIPS), 장 너비(PW), 띠 하나의 너비(SW), 바깥쪽 띠의 최대 꺾임 각도(AMP)
  var STRIPS = 12, PW = 360, SW = PW / STRIPS, AMP = 6.5;

  // 면($face)을 복사해 띠 안에 넣을 쪽 전체 복사본을 만들고, offset만큼 왼쪽으로 민다.
  function makeSheet($face, offset) {
    return $face.clone().removeClass('face front back').addClass('sheet').css('left', -offset);
  }

  // 각 책장마다 세로 띠 12개를 만들어 앞 띠의 끝에 다음 띠를 이어 붙인다.
  $leaves.each(function () {
    var $leaf = $(this);
    var $front = $leaf.children('.face.front');   // 앞면
    var $back  = $leaf.children('.face.back');    // 뒷면
    var $parent = $leaf;                          // 다음 띠를 붙일 부모
    for (var k = 0; k < STRIPS; k++) {
      var t = (k + 1) / STRIPS;                   // 책등에서 바깥쪽으로 갈수록 0 → 1
      // 띠 요소를 만든다. 첫 띠는 장의 왼쪽 끝에, 나머지는 앞 띠의 오른쪽 끝에 놓인다.
      var $strip = $('<div class="strip" aria-hidden="true"></div>').css({ left: k ? SW : 0, width: SW });
      // 바깥쪽 띠일수록 더 크게 꺾이고(--amp), 그늘도 더 진해진다(--shade).
      $strip[0].style.setProperty('--amp', (AMP * t).toFixed(2) + 'deg');
      $strip[0].style.setProperty('--shade', (0.03 + 0.22 * t * t).toFixed(3));
      // 띠의 앞면 조각과 뒷면 조각에 해당 위치의 쪽 복사본을 넣는다.
      $('<div class="slice slice-front"></div>').append(makeSheet($front, k * SW)).appendTo($strip);
      var $sb = $('<div class="slice slice-back"></div>').append(makeSheet($back, PW - (k + 1) * SW)).appendTo($strip);
      // 뒤표지라면 책등 쪽 첫 띠와 바깥쪽 마지막 띠에 모서리용 클래스를 붙인다.
      if ($back.hasClass('back-cover')) {
        if (k === 0) $sb.addClass('is-spine-edge');
        if (k === STRIPS - 1) $sb.addClass('is-outer-edge');
      }
      // 띠를 부모에 붙이고, 이 띠를 다음 띠의 부모로 삼는다.
      $parent.append($strip);
      $parent = $strip;
    }
  });

  // 책 뒤 그림자 요소를 책 안에 추가한다.
  $book.append('<div class="book-shade"></div>');
  // 책등 받침: 펼친 두 쪽 사이(가장자리가 반투명하게 그려지는 곳)로 흰 배경이 비치지 않게 가운데에 깐다.
  $book.append('<div class="book-spine"></div>');

  var shapeTimer = null;     // 책 위치·양옆 정보 크기 변경을 늦춰 실행하는 타이머
  var leaveTimer = null;     // 마우스가 나간 뒤 책을 덮는 타이머
  var fromEndTimer = null;   // 뒤표지에서 돌아갈 때 그림자 고정(from-end)을 푸는 타이머

  // 사진과 표지 이미지를 미리 디코딩해 둔다.
  $('.photo, .cover-img').each(function () {
    if (this.decode) this.decode().catch(function () {});
  });

  // 멈춰 있을 때의 쌓임 순서(z-index)를 돌려준다.
  // 넘어간 장은 뒤의 장일수록 위, 넘어가지 않은 장은 앞의 장일수록 위.
  function restingZ(i) {
    return $leaves.eq(i).hasClass('is-flipped') ? i + 1 : N - i;
  }

  // i번째 장을 delay 뒤에 넘긴다. toFlipped가 true면 앞으로, false면 되돌린다.
  function flipLeaf(i, toFlipped, delay) {
    var $leaf = $leaves.eq(i);
    // 이 장의 애니메이션 번호를 하나 올려 둔다.
    var token = (tokens[i] || 0) + 1;
    tokens[i] = token;

    setTimeout(function () {
      // 휘는 애니메이션 클래스를 지우고 레이아웃을 다시 계산해서, 같은 애니메이션이 처음부터 다시 실행되게 한다.
      $leaf.removeClass('turn-fwd turn-back');
      void $leaf[0].offsetWidth;
      // 넘어가는 동안 맨 위로 올리고, 넘기는 중 표시(is-moving)와 휘는 방향을 붙이고, 회전 상태를 바꾼다.
      $leaf.css('z-index', 100 + (toFlipped ? i : N - i))
           .addClass('is-moving ' + (toFlipped ? 'turn-fwd' : 'turn-back'))
           .toggleClass('is-flipped', toFlipped);

      // 넘김이 끝나면 넘기는 중 표시를 지우고 쌓임 순서를 원래대로 돌린다.
      setTimeout(function () {
        if (tokens[i] !== token) return;   // 그 사이 같은 장에 새 애니메이션이 시작됐으면 아무것도 하지 않는다.
        $leaf.removeClass('is-moving turn-fwd turn-back').css('z-index', restingZ(i));
      }, $book.hasClass('is-closing') ? CLOSE_FLIP_MS : FLIP_MS);
    }, delay);
  }

  // target 장 수만큼 넘어간 상태로 책을 바꾼다. (0 = 덮기, N = 뒤표지)
  function goTo(target) {
    // target을 0 ~ N 범위로 제한하고, 지금과 같으면 끝낸다.
    target = Math.max(0, Math.min(N, target));
    if (target === current) return;

    var closing = target === 0;                              // 덮는 중인지 여부
    var gap = closing ? CLOSE_STAGGER_MS : STAGGER_MS;       // 장 사이 시작 간격
    var step = 0;                                            // 지금까지 예약한 장 수
    var lead = 0;                                            // 넘기기 전에 기다릴 시간
    $book.toggleClass('is-closing', closing);
    // 이전 이동에서 남은 그림자 고정(from-end)을 풀어 둔다.
    clearTimeout(fromEndTimer);
    $book.removeClass('from-end close-from-end');

    // 뒤표지 상태에서 되돌아갈 때: 책을 먼저 펼침 위치(is-open)로 옮기고, LEAD_MS 뒤에 장을 넘긴다.
    // 이때 오른쪽 절반은 장이 넘어올 때까지 비어 있으므로, from-end를 붙여 그림자를 지워 두고,
    // 첫 장이 오른쪽에 다 넘어온 뒤에 from-end를 떼어 그림자를 다시 보이게 한다.
    // 뒤표지에서 바로 덮을 때는 장이 하나씩 넘어가는 동안 왼쪽·오른쪽이 번갈아 비므로,
    // from-end 대신 close-from-end를 붙여 마지막 장(앞표지)이 다 넘어올 때까지 그림자를 지워 둔다.
    if (current === N && target < N) {
      clearTimeout(shapeTimer);
      var holdClass = closing ? 'close-from-end' : 'from-end';
      var holdMs = closing ? LEAD_MS + (N - 1) * gap + CLOSE_FLIP_MS : LEAD_MS + FLIP_MS;
      $book.removeClass('is-end').addClass('is-open ' + holdClass);
      lead = LEAD_MS;
      fromEndTimer = setTimeout(function () { $book.removeClass(holdClass); }, holdMs);
    }

    // 앞으로 갈 때는 앞 장부터, 뒤로 갈 때는 뒤 장부터 차례로 넘긴다.
    if (target > current) {
      for (var i = current; i < target; i++) flipLeaf(i, true, lead + step++ * gap);
    } else {
      for (var j = current - 1; j >= target; j--) flipLeaf(j, false, lead + step++ * gap);
    }
    current = target;
    updateState();

    // 덮을 때는 마지막 장이 절반쯤 넘어간 뒤에 책 위치와 양옆 정보 크기를 바꾸고,
    // 그 밖에는 바로 바꾼다.
    clearTimeout(shapeTimer);
    if (closing) {
      shapeTimer = setTimeout(updateShape, lead + (step - 1) * gap + FLIP_MS * 0.55);
    } else {
      updateShape();
    }
  }

  // 책 위치와 양옆 정보 크기를 지금 상태에 맞춘다.
  function updateShape() {
    // 펼침(is-open) / 뒤표지(is-end) 클래스를 켜고 끈다. 둘 다 없으면 닫힌 위치.
    $book.toggleClass('is-open', current > 0 && current < N)
         .toggleClass('is-end', current === N);
    // 책이 열려 있으면 양옆 날짜·장소를 작게 하는 클래스를 붙인다.
    $poster.toggleClass('is-book-open', current > 0);
    // 다 덮였으면 안내 문구를 다시 보이게 한다.
    if (current === 0) $hint.removeClass('is-hidden');
  }

  // 페이지 번호, 마우스를 올렸을 때 들리는 장, 글 등장 애니메이션, 안내 문구 숨김을 갱신한다.
  function updateState() {
    // 지금 넘어간 장 수를 data-page 속성에 기록한다.
    $book.attr('data-page', current);

    // 다음으로 넘길 장(is-next)과 이전으로 돌릴 장(is-prev)을 표시한다.
    $leaves.removeClass('is-next is-prev');
    if (current > 0 && current < N) $leaves.eq(current).addClass('is-next');
    if (current > 1) $leaves.eq(current - 1).addClass('is-prev');

    // 지금 펼쳐진 왼쪽·오른쪽 쪽에만 is-shown을 붙여 글이 떠오르게 한다.
    $('.page').removeClass('is-shown');
    if (current > 0 && current < N) {
      $leaves.eq(current - 1).find('.face.back.page, .slice-back .page').addClass('is-shown');
      $leaves.eq(current).find('.face.front.page, .slice-front .page').addClass('is-shown');
    }

    // 책이 열리면 안내 문구를 바로 숨긴다.
    if (current > 0) $hint.addClass('is-hidden');
  }

  // 책 영역 클릭 처리
  $zone.on('click', function (e) {
    // 닫힌 상태: 책장(표지)을 클릭했을 때만 펼친다.
    if (current === 0) {
      if ($(e.target).closest('.leaf').length) goTo(1);
      return;
    }
    // 뒤표지 상태: 뒤표지를 클릭하면 이전 장으로 간다. (뒤표지 옆 빈 곳 클릭은 무시)
    if (current === N) {
      if (onBackCover(e)) goTo(N - 1);
      return;
    }

    // 화면에 보이는 책 영역의 실제 위치·크기를 구해, 클릭 위치가 오른쪽 절반이면 다음 장,
    // 왼쪽 절반이면 이전 장으로 간다. (첫 펼침 상태에서는 왼쪽 클릭을 무시)
    var rect = $zone[0].getBoundingClientRect();
    if (e.clientX - rect.left >= rect.width / 2) {
      goTo(current + 1);
    } else if (current > 1) {
      goTo(current - 1);
    }
  });

  // 마우스 위치가 화면에 보이는 뒤표지 위인지 확인한다.
  // 뒤표지 상태에서는 책이 가운데로 옮겨져 뒤표지 양옆이 비어 있으므로, 책 영역 대신 뒤표지만 기준으로 삼는다.
  function onBackCover(e) {
    var r = $leaves.eq(N - 1)[0].getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  // LEAVE_DELAY_MS 뒤에 책을 덮도록 예약한다. / 예약을 취소한다.
  function scheduleClose() {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(function () { goTo(0); }, LEAVE_DELAY_MS);
  }
  function cancelClose() { clearTimeout(leaveTimer); }

  // 마우스가 책 영역을 벗어나면 책을 덮고, 그 전에 다시 들어오면 덮기를 취소한다.
  $zone.on('mouseleave', scheduleClose);
  $zone.on('mouseenter', cancelClose);

  // 뒤표지 상태에서는 마우스가 뒤표지 위에 한 번 올라간 뒤 뒤표지 밖으로 나가면 책을 덮는다.
  // (마지막 장을 넘긴 직후에는 마우스가 뒤표지 옆에 있을 수 있으므로, 한 번 올라간 뒤부터 확인한다.)
  var coverEntered = false;
  $zone.on('mousemove', function (e) {
    if (current !== N) { coverEntered = false; return; }
    if (onBackCover(e)) {
      coverEntered = true;
      cancelClose();
    } else if (coverEntered) {
      coverEntered = false;
      scheduleClose();
    }
  });

  // 처음 상태: 책장 쌓임 순서를 정하고, 상태와 책 위치를 초기화한다.
  $leaves.each(function (i) { $(this).css('z-index', restingZ(i)); });
  updateState();
  updateShape();
});
