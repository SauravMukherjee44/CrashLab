import asyncio

import pytest

import backoff


def test_CL01_transient_failure_preserves_arguments_and_result(monkeypatch):
    waits = []
    monkeypatch.setattr('backoff._sync.time.sleep', waits.append)
    calls = []
    backoffs, successes, giveups = [], [], []
    failure = OSError('temporary dependency failure')
    payload = object()
    result = object()

    @backoff.on_exception(
        backoff.constant, OSError, interval=2, jitter=None, max_tries=3,
        on_backoff=backoffs.append, on_success=successes.append,
        on_giveup=giveups.append,
    )
    def operation(value, *, mode):
        calls.append((value, mode))
        if len(calls) == 1:
            raise failure
        return result

    assert operation(payload, mode='read') is result
    assert calls == [(payload, 'read'), (payload, 'read')]
    assert waits == [2]
    assert len(backoffs) == 1
    assert backoffs[0]['tries'] == 1
    assert backoffs[0]['exception'] is failure
    assert backoffs[0]['args'] == (payload,)
    assert backoffs[0]['kwargs'] == {'mode': 'read'}
    assert len(successes) == 1
    assert successes[0]['tries'] == 2
    assert giveups == []


@pytest.mark.parametrize('raise_on_giveup', [True, False])
def test_CL02_failed_retries_stop_at_limit(monkeypatch, raise_on_giveup):
    waits = []
    monkeypatch.setattr('backoff._sync.time.sleep', waits.append)
    failures = [OSError('attempt {}'.format(i)) for i in range(3)]
    calls = []
    backoffs, successes, giveups = [], [], []

    @backoff.on_exception(
        backoff.constant, OSError, interval=1, jitter=None, max_tries=3,
        raise_on_giveup=raise_on_giveup,
        on_backoff=backoffs.append, on_success=successes.append,
        on_giveup=giveups.append,
    )
    def operation():
        index = len(calls)
        calls.append(index)
        raise failures[index]

    if raise_on_giveup:
        with pytest.raises(OSError) as caught:
            operation()
        assert caught.value is failures[-1]
    else:
        assert operation() is None

    assert calls == [0, 1, 2]
    assert waits == [1, 1]
    assert [event['tries'] for event in backoffs] == [1, 2]
    assert all(event['exception'] is failures[i]
               for i, event in enumerate(backoffs))
    assert len(giveups) == 1
    assert giveups[0]['tries'] == 3
    assert giveups[0]['exception'] is failures[-1]
    assert successes == []


@pytest.mark.asyncio
async def test_CL03_cancellation_during_backoff_stops_retries(monkeypatch):
    waits = []
    calls = []
    backoffs, successes, giveups = [], [], []
    cancellation = asyncio.CancelledError()
    failure = OSError('temporary dependency failure')

    async def cancelled_sleep(seconds):
        waits.append(seconds)
        raise cancellation

    monkeypatch.setattr('backoff._async.asyncio.sleep', cancelled_sleep)

    @backoff.on_exception(
        backoff.constant, OSError, interval=4, jitter=None, max_tries=3,
        on_backoff=backoffs.append, on_success=successes.append,
        on_giveup=giveups.append,
    )
    async def operation():
        calls.append('attempt')
        raise failure

    with pytest.raises(asyncio.CancelledError) as caught:
        await operation()

    assert caught.value is cancellation
    assert calls == ['attempt']
    assert waits == [4]
    assert len(backoffs) == 1
    assert backoffs[0]['tries'] == 1
    assert backoffs[0]['exception'] is failure
    assert successes == []
    assert giveups == []
