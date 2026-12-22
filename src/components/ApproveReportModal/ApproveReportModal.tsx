"use client";

import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from "@heroui/react";
import { formatReportValue } from "@components/ReportCard/formatReportValue";
import type { Totals } from "@lib/reports/draftReport";

const SHOWN_TOTALS = ["revenue", "expenses", "total"] as const;

type ApproveReportModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  monthLabel: string;
  isSubmitting: boolean;
  totals: Totals;
  notice?: string;
};

export default function ApproveReportModal({
  isOpen,
  onClose,
  onConfirm,
  monthLabel,
  isSubmitting,
  totals,
  notice,
}: ApproveReportModalProps) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} placement="top-center">
      <ModalContent>
        <ModalHeader>Approve & Lock {monthLabel}?</ModalHeader>
        <ModalBody>
          {notice && <p role="alert" className="text-warning-600">{notice}</p>}
          <dl className="flex flex-col gap-1">
            {SHOWN_TOTALS.map((key) => (
              <div key={key} className="flex justify-between">
                <dt className="font-bold capitalize">{key}</dt>
                <dd>{formatReportValue(key, totals[key])}</dd>
              </div>
            ))}
          </dl>
          <p>
            Once approved, this report becomes read-only. Late Plaid revisions
            to this month will not be reflected in the locked snapshot.
          </p>
        </ModalBody>
        <ModalFooter>
          <Button
            color="default"
            variant="flat"
            onPress={onClose}
            isDisabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            color="success"
            onPress={onConfirm}
            isLoading={isSubmitting}
            isDisabled={isSubmitting}
          >
            Approve
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
